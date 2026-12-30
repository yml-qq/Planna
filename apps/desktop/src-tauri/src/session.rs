use std::sync::Mutex;
use std::time::{Duration, Instant};

use planna_desktop_core::AccountBinding;
use reqwest::blocking::{Client, RequestBuilder, Response};
use serde::{Deserialize, Serialize};

const KEYRING_SERVICE: &str = "app.planna.desktop";
const LEGACY_KEYRING_USER: &str = "refresh-token";
const REFRESH_LEEWAY: Duration = Duration::from_secs(60);

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AuthUser {
    pub id: String,
    pub email: String,
    pub nickname: String,
}

impl AuthUser {
    pub fn account_binding(&self, updated_at: &str) -> AccountBinding {
        AccountBinding {
            user_id: self.id.clone(),
            email: self.email.clone(),
            nickname: self.nickname.clone(),
            updated_at: updated_at.to_string(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum SessionStatus {
    SignedIn,
    Offline,
    SignedOut,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct SessionDto {
    pub status: SessionStatus,
    pub user: Option<AuthUser>,
}

#[derive(Clone)]
struct AccessToken {
    value: String,
    expires_at: Instant,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum SessionMode {
    SignedIn,
    Offline,
    SignedOut,
}

struct SessionInner {
    mode: SessionMode,
    base_url: Option<String>,
    user: Option<AuthUser>,
    access: Option<AccessToken>,
    generation: u64,
}

impl SessionInner {
    fn new() -> Self {
        Self {
            mode: SessionMode::SignedOut,
            base_url: None,
            user: None,
            access: None,
            generation: 0,
        }
    }

    fn set_online(&mut self, base_url: String, user: AuthUser, access: AccessToken) {
        self.mode = SessionMode::SignedIn;
        self.base_url = Some(base_url);
        self.user = Some(user);
        self.access = Some(access);
        self.generation = self.generation.wrapping_add(1);
    }

    fn set_offline(&mut self, base_url: String, user: AuthUser) {
        self.mode = SessionMode::Offline;
        self.base_url = Some(base_url);
        self.user = Some(user);
        self.access = None;
        self.generation = self.generation.wrapping_add(1);
    }

    fn reset(&mut self) {
        self.mode = SessionMode::SignedOut;
        self.base_url = None;
        self.user = None;
        self.access = None;
        self.generation = self.generation.wrapping_add(1);
    }

    fn snapshot(&self) -> SessionDto {
        let status = match self.mode {
            SessionMode::SignedIn => SessionStatus::SignedIn,
            SessionMode::Offline => SessionStatus::Offline,
            SessionMode::SignedOut => SessionStatus::SignedOut,
        };
        SessionDto {
            status,
            user: if self.mode == SessionMode::SignedOut {
                None
            } else {
                self.user.clone()
            },
        }
    }
}

/// Refresh credentials live only in the OS credential store. Tests inject an in-memory
/// implementation; production never falls back to SQLite or a plain file.
pub trait RefreshTokenStore: Send + Sync {
    fn store(&self, user_id: &str, refresh_token: &str) -> Result<(), String>;
    fn read(&self, user_id: &str) -> Result<Option<String>, String>;
    fn read_legacy(&self) -> Result<Option<String>, String>;
    /// Clears the per-user entry when provided, and always clears the legacy single entry.
    fn clear(&self, user_id: Option<&str>) -> Result<(), String>;
}

struct KeyringRefreshStore;

impl KeyringRefreshStore {
    fn username(user_id: &str) -> String {
        format!("refresh-token:{user_id}")
    }

    fn read_username(username: &str) -> Result<Option<String>, String> {
        let entry = keyring::Entry::new(KEYRING_SERVICE, username)
            .map_err(|_| "KEYRING_UNAVAILABLE".to_string())?;
        match entry.get_password() {
            Ok(value) => Ok(Some(value)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(_) => Err("KEYRING_UNAVAILABLE".to_string()),
        }
    }

    fn delete_username(username: &str) -> Result<(), String> {
        let entry = keyring::Entry::new(KEYRING_SERVICE, username)
            .map_err(|_| "KEYRING_UNAVAILABLE".to_string())?;
        match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(_) => Err("KEYRING_UNAVAILABLE".to_string()),
        }
    }
}

impl RefreshTokenStore for KeyringRefreshStore {
    fn store(&self, user_id: &str, refresh_token: &str) -> Result<(), String> {
        let entry = keyring::Entry::new(KEYRING_SERVICE, &Self::username(user_id))
            .map_err(|_| "KEYRING_UNAVAILABLE".to_string())?;
        entry
            .set_password(refresh_token)
            .map_err(|_| "KEYRING_UNAVAILABLE".to_string())
    }

    fn read(&self, user_id: &str) -> Result<Option<String>, String> {
        Self::read_username(&Self::username(user_id))
    }

    fn read_legacy(&self) -> Result<Option<String>, String> {
        Self::read_username(LEGACY_KEYRING_USER)
    }

    fn clear(&self, user_id: Option<&str>) -> Result<(), String> {
        let mut result = Ok(());
        if let Some(user_id) = user_id
            && let Err(error) = Self::delete_username(&Self::username(user_id))
        {
            result = Err(error);
        }
        if let Err(error) = Self::delete_username(LEGACY_KEYRING_USER) {
            result = Err(error);
        }
        result
    }
}

/// Server token payload. It is never serialized to the UI or written to SQLite.
#[derive(Clone, Deserialize)]
pub(crate) struct AuthTokens {
    pub access_token: String,
    pub refresh_token: String,
    pub expires_in: i32,
    pub user: AuthUser,
}

pub(crate) enum RefreshError {
    Unauthorized,
    Unavailable,
}

pub(crate) trait RefreshApi: Send + Sync {
    fn refresh(&self, base_url: &str, refresh_token: &str) -> Result<AuthTokens, RefreshError>;
}

struct ReqwestRefreshApi {
    client: Client,
}

impl RefreshApi for ReqwestRefreshApi {
    fn refresh(&self, base_url: &str, refresh_token: &str) -> Result<AuthTokens, RefreshError> {
        let response = self
            .client
            .post(format!(
                "{}/auth/refresh",
                normalize_base_url_unchecked(base_url)
            ))
            .json(&serde_json::json!({ "refresh_token": refresh_token }))
            .send()
            .map_err(|_| RefreshError::Unavailable)?;
        if response.status() == reqwest::StatusCode::UNAUTHORIZED {
            return Err(RefreshError::Unauthorized);
        }
        if !response.status().is_success() {
            return Err(RefreshError::Unavailable);
        }
        response
            .json::<AuthTokens>()
            .map_err(|_| RefreshError::Unavailable)
    }
}

pub trait MonotonicClock: Send + Sync {
    fn now(&self) -> Instant;
}

struct SystemClock;

impl MonotonicClock for SystemClock {
    fn now(&self) -> Instant {
        Instant::now()
    }
}

pub struct SessionManager {
    inner: Mutex<SessionInner>,
    refresh_gate: Mutex<()>,
    client: Client,
    refresh_api: Box<dyn RefreshApi>,
    refresh_store: Box<dyn RefreshTokenStore>,
    clock: Box<dyn MonotonicClock>,
}

impl SessionManager {
    pub fn new() -> Self {
        let client = Client::builder()
            .timeout(Duration::from_secs(20))
            .build()
            .unwrap_or_else(|_| Client::new());
        Self::with_parts(
            client.clone(),
            Box::new(ReqwestRefreshApi { client }),
            Box::new(KeyringRefreshStore),
            Box::new(SystemClock),
        )
    }

    fn with_parts(
        client: Client,
        refresh_api: Box<dyn RefreshApi>,
        refresh_store: Box<dyn RefreshTokenStore>,
        clock: Box<dyn MonotonicClock>,
    ) -> Self {
        Self {
            inner: Mutex::new(SessionInner::new()),
            refresh_gate: Mutex::new(()),
            client,
            refresh_api,
            refresh_store,
            clock,
        }
    }

    pub fn snapshot(&self) -> SessionDto {
        self.inner
            .lock()
            .map(|inner| inner.snapshot())
            .unwrap_or(SessionDto {
                status: SessionStatus::SignedOut,
                user: None,
            })
    }

    pub fn install_login(&self, base_url: &str, tokens: AuthTokens) -> Result<SessionDto, String> {
        let base_url = normalize_base_url(base_url)?;
        self.refresh_store
            .store(&tokens.user.id, &tokens.refresh_token)?;
        let expires_at = self
            .clock
            .now()
            .checked_add(Duration::from_secs(tokens.expires_in.max(0) as u64))
            .ok_or_else(|| "INVALID_SESSION_EXPIRY".to_string())?;
        let access = AccessToken {
            value: tokens.access_token,
            expires_at,
        };
        let mut inner = self
            .inner
            .lock()
            .map_err(|_| "SESSION_LOCK_POISONED".to_string())?;
        inner.set_online(base_url, tokens.user, access);
        let snapshot = inner.snapshot();
        drop(inner);
        let _ = self.refresh_store.clear(None);
        Ok(snapshot)
    }

    pub fn restore(
        &self,
        base_url: &str,
        bound_user: Option<&AuthUser>,
    ) -> Result<SessionDto, String> {
        let base_url = normalize_base_url(base_url)?;
        let _gate = self
            .refresh_gate
            .lock()
            .map_err(|_| "SESSION_LOCK_POISONED".to_string())?;
        let refresh_token = match bound_user {
            Some(user) => match self.refresh_store.read(&user.id)? {
                Some(token) => Some(token),
                None => self.refresh_store.read_legacy()?,
            },
            None => self.refresh_store.read_legacy()?,
        };
        let Some(refresh_token) = refresh_token else {
            self.reset_inner()?;
            return Err("NO_SESSION".to_string());
        };

        match self.refresh_api.refresh(&base_url, &refresh_token) {
            Ok(tokens) => {
                if let Some(bound) = bound_user
                    && bound.id != tokens.user.id
                {
                    let _ = self.refresh_store.clear(Some(bound.id.as_str()));
                    self.reset_inner()?;
                    return Err("ACCOUNT_MISMATCH".to_string());
                }
                let snapshot = self.accept_refreshed_tokens(&base_url, tokens)?;
                let _ = self.refresh_store.clear(None);
                Ok(snapshot)
            }
            Err(RefreshError::Unauthorized) => {
                let _ = self
                    .refresh_store
                    .clear(bound_user.map(|user| user.id.as_str()));
                self.reset_inner()?;
                Err("SESSION_EXPIRED".to_string())
            }
            Err(RefreshError::Unavailable) => match bound_user {
                Some(user) => {
                    let mut inner = self
                        .inner
                        .lock()
                        .map_err(|_| "SESSION_LOCK_POISONED".to_string())?;
                    inner.set_offline(base_url, user.clone());
                    Ok(inner.snapshot())
                }
                None => {
                    self.reset_inner()?;
                    Err("NETWORK_ERROR".to_string())
                }
            },
        }
    }

    pub fn access_token(&self, base_url: &str) -> Result<String, String> {
        let requested = normalize_base_url(base_url)?;
        {
            let inner = self
                .inner
                .lock()
                .map_err(|_| "SESSION_LOCK_POISONED".to_string())?;
            if inner.mode == SessionMode::SignedOut {
                return Err("NOT_SIGNED_IN".to_string());
            }
            if inner.base_url.as_deref() != Some(requested.as_str()) {
                return Err("BASE_URL_MISMATCH".to_string());
            }
            if inner.mode == SessionMode::SignedIn
                && let Some(access) = &inner.access
                && access.expires_at > self.clock.now() + REFRESH_LEEWAY
            {
                return Ok(access.value.clone());
            }
        }
        self.refresh_access_token(&requested, None)
    }

    fn refresh_access_token(
        &self,
        base_url: &str,
        failed_access_token: Option<&str>,
    ) -> Result<String, String> {
        let _gate = self
            .refresh_gate
            .lock()
            .map_err(|_| "SESSION_LOCK_POISONED".to_string())?;
        let (user, base_url) = {
            let inner = self
                .inner
                .lock()
                .map_err(|_| "SESSION_LOCK_POISONED".to_string())?;
            if inner.mode == SessionMode::SignedOut {
                return Err("NOT_SIGNED_IN".to_string());
            }
            if inner.base_url.as_deref() != Some(base_url) {
                return Err("BASE_URL_MISMATCH".to_string());
            }
            if inner.mode == SessionMode::SignedIn
                && let Some(access) = &inner.access
            {
                let reusable = match failed_access_token {
                    Some(failed) => access.value != failed,
                    None => access.expires_at > self.clock.now() + REFRESH_LEEWAY,
                };
                if reusable {
                    return Ok(access.value.clone());
                }
            }
            let user = inner
                .user
                .clone()
                .ok_or_else(|| "NOT_SIGNED_IN".to_string())?;
            let base_url = inner
                .base_url
                .clone()
                .ok_or_else(|| "NOT_SIGNED_IN".to_string())?;
            (user, base_url)
        };

        let refresh_token = match self.refresh_store.read(&user.id)? {
            Some(token) => Some(token),
            None => self.refresh_store.read_legacy()?,
        };
        let Some(refresh_token) = refresh_token else {
            let _ = self.refresh_store.clear(Some(&user.id));
            self.reset_inner()?;
            return Err("SESSION_EXPIRED".to_string());
        };

        match self.refresh_api.refresh(&base_url, &refresh_token) {
            Ok(tokens) => {
                if tokens.user.id != user.id {
                    let _ = self.refresh_store.clear(Some(&user.id));
                    self.reset_inner()?;
                    return Err("ACCOUNT_MISMATCH".to_string());
                }
                let access = self.access_from_tokens(&tokens)?;
                self.refresh_store
                    .store(&tokens.user.id, &tokens.refresh_token)?;
                let mut inner = self
                    .inner
                    .lock()
                    .map_err(|_| "SESSION_LOCK_POISONED".to_string())?;
                let value = access.value.clone();
                inner.set_online(base_url, tokens.user, access);
                drop(inner);
                let _ = self.refresh_store.clear(None);
                Ok(value)
            }
            Err(RefreshError::Unauthorized) => {
                let _ = self.refresh_store.clear(Some(&user.id));
                self.reset_inner()?;
                Err("SESSION_EXPIRED".to_string())
            }
            Err(RefreshError::Unavailable) => {
                let mut inner = self
                    .inner
                    .lock()
                    .map_err(|_| "SESSION_LOCK_POISONED".to_string())?;
                inner.set_offline(base_url, user);
                Err("OFFLINE".to_string())
            }
        }
    }

    fn accept_refreshed_tokens(
        &self,
        base_url: &str,
        tokens: AuthTokens,
    ) -> Result<SessionDto, String> {
        let access = self.access_from_tokens(&tokens)?;
        self.refresh_store
            .store(&tokens.user.id, &tokens.refresh_token)?;
        let mut inner = self
            .inner
            .lock()
            .map_err(|_| "SESSION_LOCK_POISONED".to_string())?;
        inner.set_online(base_url.to_string(), tokens.user, access);
        Ok(inner.snapshot())
    }

    fn access_from_tokens(&self, tokens: &AuthTokens) -> Result<AccessToken, String> {
        let expires_at = self
            .clock
            .now()
            .checked_add(Duration::from_secs(tokens.expires_in.max(0) as u64))
            .ok_or_else(|| "INVALID_SESSION_EXPIRY".to_string())?;
        Ok(AccessToken {
            value: tokens.access_token.clone(),
            expires_at,
        })
    }

    fn reset_inner(&self) -> Result<(), String> {
        let mut inner = self
            .inner
            .lock()
            .map_err(|_| "SESSION_LOCK_POISONED".to_string())?;
        inner.reset();
        Ok(())
    }

    /// Adds the in-memory access token to an API request. A 401 refreshes and retries once.
    pub fn send_with_auth<F>(&self, base_url: &str, build: F) -> Result<Response, String>
    where
        F: Fn(&Client, &str) -> RequestBuilder,
    {
        let base_url = normalize_base_url(base_url)?;
        let token = self.access_token(&base_url)?;
        let response = build(&self.client, &token)
            .send()
            .map_err(|_| "NETWORK_ERROR".to_string())?;
        if response.status() != reqwest::StatusCode::UNAUTHORIZED {
            return Ok(response);
        }
        let retry_token = self.refresh_access_token(&base_url, Some(&token))?;
        build(&self.client, &retry_token)
            .send()
            .map_err(|_| "NETWORK_ERROR".to_string())
    }

    pub fn clear_local(&self, bound_user_id: Option<&str>) -> Result<(), String> {
        let current_user = self
            .inner
            .lock()
            .ok()
            .and_then(|inner| inner.user.as_ref().map(|user| user.id.clone()));
        let clear_result = self
            .refresh_store
            .clear(bound_user_id.or(current_user.as_deref()));
        let _ = self.reset_inner();
        clear_result
    }

    pub fn sign_out(&self, base_url: &str, bound_user_id: Option<&str>) -> Result<(), String> {
        if self.snapshot().status == SessionStatus::SignedOut {
            return self.clear_local(bound_user_id);
        }
        let server_result = self.revoke_current_device(base_url);
        let local_result = self.clear_local(bound_user_id);
        server_result?;
        local_result
    }

    fn revoke_current_device(&self, base_url: &str) -> Result<(), String> {
        let base_url = normalize_base_url(base_url)?;
        let list_url = format!("{base_url}/auth/devices?limit=50");
        let page = self.send_with_auth(&base_url, |client, token| {
            client.get(list_url.as_str()).bearer_auth(token)
        })?;
        if !page.status().is_success() {
            return Err(format!("HTTP {}", page.status().as_u16()));
        }
        let page: DevicePage = page.json().map_err(|_| "INVALID_RESPONSE".to_string())?;
        let Some(current) = page.devices.into_iter().find(|device| device.is_current) else {
            return Ok(());
        };
        let revoke_url = format!("{base_url}/auth/devices/{}/revoke", current.id);
        let response = self.send_with_auth(&base_url, |client, token| {
            client
                .post(revoke_url.as_str())
                .bearer_auth(token)
                .header("Idempotency-Key", uuid::Uuid::new_v4().to_string())
                .header("If-Match", format!("\"v{}\"", current.version))
        })?;
        if !response.status().is_success() {
            return Err(format!("HTTP {}", response.status().as_u16()));
        }
        Ok(())
    }
}

#[derive(Deserialize)]
struct DeviceRow {
    id: String,
    version: i64,
    is_current: bool,
}

#[derive(Deserialize)]
struct DevicePage {
    #[serde(default)]
    devices: Vec<DeviceRow>,
}

fn normalize_base_url(base_url: &str) -> Result<String, String> {
    let value = normalize_base_url_unchecked(base_url);
    if value.is_empty() {
        Err("INVALID_BASE_URL".to_string())
    } else {
        Ok(value)
    }
}

pub(crate) fn normalize_base_url_unchecked(base_url: &str) -> String {
    base_url.trim().trim_end_matches('/').to_string()
}

#[cfg(test)]
mod tests {
    use std::collections::VecDeque;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::{Arc, Barrier};
    use std::thread;

    use super::*;

    type CallLog = Arc<Mutex<Vec<String>>>;
    type FakeClockRef = Arc<Mutex<Instant>>;

    #[derive(Clone, Default)]
    struct MemoryState {
        tokens: std::collections::HashMap<String, String>,
        legacy: Option<String>,
    }

    #[derive(Clone, Default)]
    struct MemoryStore {
        state: Arc<Mutex<MemoryState>>,
    }

    impl RefreshTokenStore for MemoryStore {
        fn store(&self, user_id: &str, refresh_token: &str) -> Result<(), String> {
            self.state
                .lock()
                .unwrap()
                .tokens
                .insert(user_id.to_string(), refresh_token.to_string());
            Ok(())
        }

        fn read(&self, user_id: &str) -> Result<Option<String>, String> {
            Ok(self.state.lock().unwrap().tokens.get(user_id).cloned())
        }

        fn read_legacy(&self) -> Result<Option<String>, String> {
            Ok(self.state.lock().unwrap().legacy.clone())
        }

        fn clear(&self, user_id: Option<&str>) -> Result<(), String> {
            let mut state = self.state.lock().unwrap();
            if let Some(user_id) = user_id {
                state.tokens.remove(user_id);
            }
            state.legacy = None;
            Ok(())
        }
    }

    struct FakeApi {
        calls: Arc<Mutex<Vec<String>>>,
        responses: Arc<Mutex<VecDeque<Result<AuthTokens, RefreshError>>>>,
        delay: Duration,
    }

    impl RefreshApi for FakeApi {
        fn refresh(
            &self,
            _base_url: &str,
            refresh_token: &str,
        ) -> Result<AuthTokens, RefreshError> {
            if !self.delay.is_zero() {
                thread::sleep(self.delay);
            }
            self.calls.lock().unwrap().push(refresh_token.to_string());
            self.responses
                .lock()
                .unwrap()
                .pop_front()
                .unwrap_or(Err(RefreshError::Unavailable))
        }
    }

    struct TestClock {
        now: Arc<Mutex<Instant>>,
    }

    impl MonotonicClock for TestClock {
        fn now(&self) -> Instant {
            *self.now.lock().unwrap()
        }
    }

    fn user(id: &str) -> AuthUser {
        AuthUser {
            id: id.to_string(),
            email: format!("{id}@example.test"),
            nickname: id.to_string(),
        }
    }

    fn tokens(id: &str, access: &str, refresh: &str, expires_in: i32) -> AuthTokens {
        AuthTokens {
            access_token: access.to_string(),
            refresh_token: refresh.to_string(),
            expires_in,
            user: user(id),
        }
    }

    fn make_manager(
        responses: Vec<Result<AuthTokens, RefreshError>>,
        store: MemoryStore,
        delay: Duration,
    ) -> (SessionManager, CallLog, FakeClockRef) {
        let calls = Arc::new(Mutex::new(Vec::new()));
        let now = Arc::new(Mutex::new(Instant::now()));
        let api = FakeApi {
            calls: calls.clone(),
            responses: Arc::new(Mutex::new(responses.into())),
            delay,
        };
        let manager = SessionManager::with_parts(
            Client::new(),
            Box::new(api),
            Box::new(store),
            Box::new(TestClock { now: now.clone() }),
        );
        (manager, calls, now)
    }

    #[test]
    fn snapshot_never_contains_tokens() {
        let store = MemoryStore::default();
        let (manager, _, _) = make_manager(vec![], store.clone(), Duration::ZERO);
        let snapshot = manager
            .install_login(
                "http://api.test/",
                tokens("u1", "access-secret", "refresh-secret", 3600),
            )
            .expect("login");
        let json = serde_json::to_string(&snapshot).unwrap();
        assert!(json.contains("signed_in"));
        assert!(!json.contains("access-secret"));
        assert!(!json.contains("refresh-secret"));
        assert_eq!(store.read("u1").unwrap().as_deref(), Some("refresh-secret"));
        assert_eq!(
            manager.access_token("http://api.test").unwrap(),
            "access-secret"
        );
        assert_eq!(
            manager.access_token("http://other.test").unwrap_err(),
            "BASE_URL_MISMATCH"
        );
    }

    #[test]
    fn concurrent_refresh_is_single_flight() {
        let store = MemoryStore::default();
        let (manager, calls, _) = make_manager(
            vec![Ok(tokens("u1", "access-2", "refresh-2", 3600))],
            store.clone(),
            Duration::from_millis(80),
        );
        manager
            .install_login("http://api.test", tokens("u1", "access-1", "refresh-1", 0))
            .expect("login");
        let manager = Arc::new(manager);
        let barrier = Arc::new(Barrier::new(3));
        let workers: Vec<_> = (0..2)
            .map(|_| {
                let manager = manager.clone();
                let barrier = barrier.clone();
                thread::spawn(move || {
                    barrier.wait();
                    manager.access_token("http://api.test")
                })
            })
            .collect();
        barrier.wait();
        for worker in workers {
            assert_eq!(worker.join().unwrap().unwrap(), "access-2");
        }
        assert_eq!(*calls.lock().unwrap(), vec!["refresh-1".to_string()]);
        assert_eq!(store.read("u1").unwrap().as_deref(), Some("refresh-2"));
    }

    #[test]
    fn unauthorized_refresh_clears_token_and_signs_out() {
        let store = MemoryStore::default();
        let (manager, _, _) = make_manager(
            vec![Err(RefreshError::Unauthorized)],
            store.clone(),
            Duration::ZERO,
        );
        manager
            .install_login("http://api.test", tokens("u1", "access-1", "refresh-1", 0))
            .expect("login");
        assert_eq!(
            manager.access_token("http://api.test").unwrap_err(),
            "SESSION_EXPIRED"
        );
        assert_eq!(manager.snapshot().status, SessionStatus::SignedOut);
        assert_eq!(store.read("u1").unwrap(), None);
    }

    #[test]
    fn network_failure_keeps_refresh_token_and_recovers_offline() {
        let store = MemoryStore::default();
        let (manager, _, _) = make_manager(
            vec![
                Err(RefreshError::Unavailable),
                Ok(tokens("u1", "access-2", "refresh-2", 60)),
            ],
            store.clone(),
            Duration::ZERO,
        );
        manager
            .install_login("http://api.test", tokens("u1", "access-1", "refresh-1", 0))
            .expect("login");
        assert_eq!(
            manager.access_token("http://api.test").unwrap_err(),
            "OFFLINE"
        );
        let offline = manager.snapshot();
        assert_eq!(offline.status, SessionStatus::Offline);
        assert_eq!(offline.user.unwrap().id, "u1");
        assert_eq!(store.read("u1").unwrap().as_deref(), Some("refresh-1"));
        assert_eq!(manager.access_token("http://api.test").unwrap(), "access-2");
        assert_eq!(manager.snapshot().status, SessionStatus::SignedIn);
        assert_eq!(store.read("u1").unwrap().as_deref(), Some("refresh-2"));
    }

    #[test]
    fn restore_network_failure_returns_offline_profile() {
        let store = MemoryStore::default();
        store.store("u1", "refresh-1").unwrap();
        let (manager, calls, _) = make_manager(
            vec![Err(RefreshError::Unavailable)],
            store.clone(),
            Duration::ZERO,
        );
        let bound = user("u1");
        let snapshot = manager
            .restore("http://api.test", Some(&bound))
            .expect("offline restore");
        assert_eq!(snapshot.status, SessionStatus::Offline);
        assert_eq!(snapshot.user.unwrap().id, "u1");
        assert_eq!(*calls.lock().unwrap(), vec!["refresh-1".to_string()]);
        assert_eq!(store.read("u1").unwrap().as_deref(), Some("refresh-1"));
    }

    #[test]
    fn restore_migrates_legacy_token_and_rejects_account_mismatch() {
        let store = MemoryStore::default();
        store.state.lock().unwrap().legacy = Some("legacy-refresh".to_string());
        let (manager, calls, _) = make_manager(
            vec![Ok(tokens("u1", "access-1", "refresh-2", 3600))],
            store.clone(),
            Duration::ZERO,
        );
        let snapshot = manager
            .restore("http://api.test/", None)
            .expect("legacy migration");
        assert_eq!(snapshot.status, SessionStatus::SignedIn);
        assert_eq!(store.read("u1").unwrap().as_deref(), Some("refresh-2"));
        assert_eq!(store.read_legacy().unwrap(), None);
        assert_eq!(*calls.lock().unwrap(), vec!["legacy-refresh".to_string()]);

        let other_store = MemoryStore::default();
        other_store.store("u1", "refresh-1").unwrap();
        let (other_manager, _, _) = make_manager(
            vec![Ok(tokens("u2", "access-2", "refresh-2", 3600))],
            other_store,
            Duration::ZERO,
        );
        let bound = user("u1");
        assert_eq!(
            other_manager
                .restore("http://api.test", Some(&bound))
                .unwrap_err(),
            "ACCOUNT_MISMATCH"
        );
        assert_eq!(other_manager.snapshot().status, SessionStatus::SignedOut);
    }

    #[test]
    fn retries_once_after_401_with_refreshed_token() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("listener");
        let address = listener.local_addr().expect("address");
        let server = thread::spawn(move || {
            let mut seen = Vec::new();
            for (status, body) in [("401 Unauthorized", ""), ("200 OK", "ok")] {
                let (mut stream, _) = listener.accept().expect("connection");
                stream
                    .set_read_timeout(Some(Duration::from_secs(5)))
                    .expect("timeout");
                let mut request = Vec::new();
                let mut chunk = [0_u8; 1024];
                while !request.windows(4).any(|window| window == b"\r\n\r\n") {
                    let read = stream.read(&mut chunk).expect("read request");
                    if read == 0 {
                        break;
                    }
                    request.extend_from_slice(&chunk[..read]);
                }
                let text = String::from_utf8_lossy(&request);
                if let Some(line) = text
                    .lines()
                    .find(|line| line.to_ascii_lowercase().starts_with("authorization:"))
                {
                    seen.push(line.to_string());
                }
                write!(
                    stream,
                    "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                )
                .expect("write response");
            }
            seen
        });

        let store = MemoryStore::default();
        let calls = Arc::new(Mutex::new(Vec::new()));
        let now = Arc::new(Mutex::new(Instant::now()));
        let api = FakeApi {
            calls: calls.clone(),
            responses: Arc::new(Mutex::new(
                vec![Ok(tokens("u1", "access-2", "refresh-2", 3600))].into(),
            )),
            delay: Duration::ZERO,
        };
        let manager = SessionManager::with_parts(
            Client::builder().no_proxy().build().expect("client"),
            Box::new(api),
            Box::new(store),
            Box::new(TestClock { now }),
        );
        let base_url = format!("http://{address}");
        manager
            .install_login(&base_url, tokens("u1", "access-1", "refresh-1", 3600))
            .expect("login");
        let url = format!("{base_url}/resource");
        let response = manager
            .send_with_auth(&base_url, |client, token| {
                client.get(url.as_str()).bearer_auth(token)
            })
            .expect("retried response");
        assert_eq!(response.status(), reqwest::StatusCode::OK);
        let seen = server.join().expect("server");
        assert_eq!(seen.len(), 2);
        assert!(seen[0].to_ascii_lowercase().contains("bearer access-1"));
        assert!(seen[1].to_ascii_lowercase().contains("bearer access-2"));
        assert_eq!(*calls.lock().unwrap(), vec!["refresh-1".to_string()]);
    }

    #[test]
    fn clear_local_removes_user_and_legacy_credentials() {
        let store = MemoryStore::default();
        store.store("u1", "refresh-1").unwrap();
        store.state.lock().unwrap().legacy = Some("legacy".to_string());
        let (manager, _, _) = make_manager(vec![], store.clone(), Duration::ZERO);
        manager
            .install_login("http://api.test", tokens("u1", "access", "refresh-1", 60))
            .unwrap();
        manager.clear_local(Some("u1")).unwrap();
        assert_eq!(manager.snapshot().status, SessionStatus::SignedOut);
        assert_eq!(store.read("u1").unwrap(), None);
        assert_eq!(store.read_legacy().unwrap(), None);
    }
}
