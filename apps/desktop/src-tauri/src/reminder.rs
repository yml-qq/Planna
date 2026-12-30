use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::Duration;

use chrono::{DateTime, Utc};
use planna_desktop_core::reminder::rules;
use planna_desktop_core::{
    EntityType, ReminderDispatcher, ReminderEngine, ReminderEvent, ReminderItem, ReminderSettings,
    ReminderSnapshot,
};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_notification::NotificationExt;

use crate::AppState;

const FIRED_EVENT: &str = "reminder://fired";
const POLL_CEILING: Duration = Duration::from_secs(60);
const MIN_WAIT: Duration = Duration::from_millis(25);
const NOTIFICATION_SOUND: &[u8] = include_bytes!("../assets/notification.wav");
const NOTIFICATION_SOUND_FILE: &str = "notification.wav";

fn prepare_notification_sound(app: &AppHandle) -> Option<PathBuf> {
    let directory = app.path().app_data_dir().ok()?;
    if let Err(error) = std::fs::create_dir_all(&directory) {
        eprintln!("cannot create notification sound directory: {error}");
        return None;
    }
    let path = directory.join(NOTIFICATION_SOUND_FILE);
    let up_to_date = std::fs::read(&path)
        .map(|existing| existing == NOTIFICATION_SOUND)
        .unwrap_or(false);
    if !up_to_date
        && let Err(error) = std::fs::write(&path, NOTIFICATION_SOUND)
    {
        eprintln!("cannot write notification sound: {error}");
        return None;
    }
    Some(path)
}

#[cfg(target_os = "windows")]
fn play_sound_file(path: &Path) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;

    #[link(name = "winmm")]
    unsafe extern "system" {
        fn PlaySoundW(sound: *const u16, module: *mut core::ffi::c_void, flags: u32) -> i32;
    }

    const SND_ASYNC: u32 = 0x0001;
    const SND_NODEFAULT: u32 = 0x0002;
    const SND_FILENAME: u32 = 0x0002_0000;

    let wide: Vec<u16> = path
        .as_os_str()
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let played = unsafe {
        PlaySoundW(
            wide.as_ptr(),
            std::ptr::null_mut(),
            SND_FILENAME | SND_ASYNC | SND_NODEFAULT,
        )
    };
    if played == 0 {
        Err("cannot play notification sound".to_string())
    } else {
        Ok(())
    }
}

#[cfg(not(target_os = "windows"))]
fn play_sound_file(path: &Path) -> Result<(), String> {
    use std::process::{Command, Stdio};

    #[cfg(target_os = "macos")]
    let programs = ["afplay"];
    #[cfg(all(unix, not(target_os = "macos")))]
    let programs = ["paplay", "pw-play", "aplay"];
    #[cfg(not(any(target_os = "macos", unix)))]
    let programs: [&str; 0] = [];

    let mut last_error = "no audio player available".to_string();
    for program in programs {
        match Command::new(program)
            .arg(path)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
        {
            Ok(_) => return Ok(()),
            Err(error) => last_error = format!("{program}: {error}"),
        }
    }
    Err(last_error)
}

struct ShellDispatcher {
    app: AppHandle,
    sound_path: Option<PathBuf>,
}

impl ShellDispatcher {
    fn permission_state(&self) -> String {
        match self.app.notification().permission_state() {
            Ok(state) => permission_string(state),
            Err(_) => "unknown".to_string(),
        }
    }
}

fn permission_string(state: tauri_plugin_notification::PermissionState) -> String {
    use tauri_plugin_notification::PermissionState;
    match state {
        PermissionState::Granted => "granted".to_string(),
        PermissionState::Denied => "denied".to_string(),
        PermissionState::Prompt | PermissionState::PromptWithRationale => "unknown".to_string(),
    }
}

impl ReminderDispatcher for ShellDispatcher {
    fn window_focused(&self) -> bool {
        self.app
            .get_webview_window("main")
            .map(|window| {
                window.is_visible().unwrap_or(true) && window.is_focused().unwrap_or(false)
            })
            .unwrap_or(false)
    }

    fn permission_granted(&self) -> bool {
        matches!(
            self.app.notification().permission_state(),
            Ok(tauri_plugin_notification::PermissionState::Granted)
        )
    }

    fn send_system(&self, event: &ReminderEvent) -> Result<(), String> {
        #[cfg(windows)]
        {
            send_windows_toast(
                &self.app.config().identifier,
                &event.item.title,
                &event.item.body,
            )
        }
        #[cfg(not(windows))]
        {
            self.app
                .notification()
                .builder()
                .title(event.item.title.clone())
                .body(event.item.body.clone())
                .show()
                .map_err(|error| error.to_string())
        }
    }

    fn emit_fired(&self, event: &ReminderEvent) -> Result<(), String> {
        self.app
            .emit(FIRED_EVENT, event)
            .map_err(|error| error.to_string())
    }

    fn play_sound(&self) -> Result<(), String> {
        let Some(path) = self.sound_path.as_deref() else {
            return Err("notification sound unavailable".to_string());
        };
        play_sound_file(path)
    }
}

#[cfg(windows)]
fn send_windows_toast(app_id: &str, title: &str, body: &str) -> Result<(), String> {
    let mut notification = notify_rust::Notification::new();
    notification.app_id(app_id).summary(title).body(body);
    notification
        .show()
        .map(|_| ())
        .map_err(|error| error.to_string())
}

/// Registers an HKCU AppUserModelID for Windows toast notifications so development builds do
/// not fall back to the "Windows PowerShell" identity. The icon is bundled so the toast header
/// shows Planna's icon even when running from target/debug.
#[cfg(windows)]
fn register_windows_app_id(app: &AppHandle, app_data_dir: &Path) {
    use windows_registry::CURRENT_USER;

    let identifier = app.config().identifier.clone();
    let display_name = app
        .config()
        .product_name
        .clone()
        .unwrap_or_else(|| "Planna".to_string());
    let icon_path = app_data_dir.join("reminder-icon.png");
    let icon_uri = if let Some(parent) = icon_path.parent()
        && std::fs::create_dir_all(parent).is_ok()
        && std::fs::write(&icon_path, include_bytes!("../icons/icon.png")).is_ok()
    {
        icon_path.to_string_lossy().into_owned()
    } else {
        String::new()
    };
    let key_path = format!("Software\\Classes\\AppUserModelId\\{identifier}");
    match CURRENT_USER.create(key_path) {
        Ok(key) => {
            if let Err(error) = key.set_string("DisplayName", display_name) {
                eprintln!("cannot register reminder AUMID display name: {error}");
            }
            if !icon_uri.is_empty()
                && let Err(error) = key.set_string("IconUri", icon_uri)
            {
                eprintln!("cannot register reminder AUMID icon: {error}");
            }
        }
        Err(error) => eprintln!("cannot register reminder AUMID: {error}"),
    }
}

/// Process-wide reminder service: one engine + one background scheduler thread.
pub struct ReminderHost {
    engine: Mutex<ReminderEngine>,
    dispatcher: Arc<ShellDispatcher>,
    generation: AtomicU64,
    wake_lock: Mutex<()>,
    wake_signal: Condvar,
}

impl ReminderHost {
    pub fn start(app: AppHandle, db_path: PathBuf) -> Result<Arc<Self>, String> {
        #[cfg(windows)]
        if let Some(app_data_dir) = db_path.parent() {
            register_windows_app_id(&app, app_data_dir);
        }
        let engine = ReminderEngine::open(&db_path).map_err(|error| error.to_string())?;
        let sound_path = prepare_notification_sound(&app);
        let host = Arc::new(Self {
            engine: Mutex::new(engine),
            dispatcher: Arc::new(ShellDispatcher { app, sound_path }),
            generation: AtomicU64::new(0),
            wake_lock: Mutex::new(()),
            wake_signal: Condvar::new(),
        });
        let worker = Arc::clone(&host);
        std::thread::Builder::new()
            .name("planna-reminder".to_string())
            .spawn(move || worker.run_loop())
            .map_err(|error| format!("cannot start reminder thread: {error}"))?;
        Ok(host)
    }

    pub fn wake(&self) {
        self.generation.fetch_add(1, Ordering::SeqCst);
        let _guard = self
            .wake_lock
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        self.wake_signal.notify_all();
    }

    fn run_loop(self: Arc<Self>) {
        loop {
            let generation = self.generation.load(Ordering::SeqCst);
            let wait = match self.tick(Utc::now()) {
                Ok(Some(next_due)) => {
                    let remaining = (next_due - Utc::now()).num_milliseconds();
                    Duration::from_millis(remaining.clamp(25, 60_000) as u64)
                }
                Ok(None) => POLL_CEILING,
                Err(error) => {
                    eprintln!("reminder tick failed: {error}");
                    Duration::from_secs(5)
                }
            };
            if self.generation.load(Ordering::SeqCst) != generation {
                continue;
            }
            let guard = self
                .wake_lock
                .lock()
                .unwrap_or_else(|error| error.into_inner());
            if self.generation.load(Ordering::SeqCst) != generation {
                continue;
            }
            let _ = self
                .wake_signal
                .wait_timeout(guard, wait.max(MIN_WAIT))
                .unwrap_or_else(|error| error.into_inner());
        }
    }

    fn tick(&self, now: DateTime<Utc>) -> Result<Option<DateTime<Utc>>, String> {
        let mut engine = self
            .engine
            .lock()
            .map_err(|_| "reminder engine lock poisoned".to_string())?;
        engine
            .tick(self.dispatcher.as_ref(), now)
            .map_err(|error| error.to_string())
    }

    fn snapshot_inner(&self) -> Result<ReminderSnapshot, String> {
        let permission = self.dispatcher.permission_state();
        let engine = self
            .engine
            .lock()
            .map_err(|_| "reminder engine lock poisoned".to_string())?;
        engine
            .snapshot(&permission)
            .map_err(|error| error.to_string())
    }

    pub fn snapshot(&self) -> Result<ReminderSnapshot, String> {
        self.snapshot_inner()
    }

    pub fn update_settings(&self, settings: ReminderSettings) -> Result<ReminderSnapshot, String> {
        {
            let mut engine = self
                .engine
                .lock()
                .map_err(|_| "reminder engine lock poisoned".to_string())?;
            engine
                .update_settings(settings)
                .map_err(|error| error.to_string())?;
        }
        self.wake();
        self.snapshot_inner()
    }

    pub fn snooze(&self, delivery_key: &str, minutes: u32) -> Result<(), String> {
        {
            let mut engine = self
                .engine
                .lock()
                .map_err(|_| "reminder engine lock poisoned".to_string())?;
            engine
                .snooze(delivery_key, minutes, Utc::now())
                .map_err(|error| error.to_string())?;
        }
        self.wake();
        Ok(())
    }

    pub fn mark_read(&self, delivery_key: &str) -> Result<(), String> {
        let mut engine = self
            .engine
            .lock()
            .map_err(|_| "reminder engine lock poisoned".to_string())?;
        engine
            .mark_read(delivery_key, Utc::now())
            .map_err(|error| error.to_string())
    }

    pub fn request_permission(&self) -> String {
        match self.dispatcher.app.notification().request_permission() {
            Ok(state) => permission_string(state),
            Err(_) => "unknown".to_string(),
        }
    }

    pub fn test_notification(&self) -> Result<(), String> {
        let now = rules::format_instant(Utc::now());
        let item = ReminderItem {
            delivery_key: format!("test:{}", uuid::Uuid::new_v4()),
            entity_type: EntityType::Task,
            entity_id: String::new(),
            parent_id: None,
            title: "测试提醒".to_string(),
            body: "提醒功能运行正常，这是一条测试提醒。".to_string(),
            scheduled_for: now.clone(),
            fired_at: Some(now),
        };
        let (use_system, sound_enabled) = {
            let engine = self
                .engine
                .lock()
                .map_err(|_| "reminder engine lock poisoned".to_string())?;
            let settings = engine.settings();
            (
                settings.system_notifications
                    && self.dispatcher.permission_granted()
                    && !self.dispatcher.window_focused(),
                settings.sound_enabled,
            )
        };
        if sound_enabled
            && let Err(error) = self.dispatcher.play_sound()
        {
            eprintln!("reminder sound failed: {error}");
        }
        if use_system {
            let notification = ReminderEvent {
                item: item.clone(),
                presentation: "notification".to_string(),
            };
            if self.dispatcher.send_system(&notification).is_ok() {
                return Ok(());
            }
        }
        let popup = ReminderEvent {
            item,
            presentation: "popup".to_string(),
        };
        self.dispatcher.emit_fired(&popup)
    }
}

#[tauri::command]
pub(crate) fn reminder_snapshot(state: State<'_, AppState>) -> Result<ReminderSnapshot, String> {
    state.reminders.snapshot()
}

#[tauri::command]
pub(crate) fn reminder_settings_update(
    state: State<'_, AppState>,
    settings: ReminderSettings,
) -> Result<ReminderSnapshot, String> {
    state.reminders.update_settings(settings)
}

#[tauri::command]
pub(crate) fn reminder_snooze(
    state: State<'_, AppState>,
    delivery_key: String,
    minutes: u32,
) -> Result<(), String> {
    state.reminders.snooze(&delivery_key, minutes)
}

#[tauri::command]
pub(crate) fn reminder_mark_read(
    state: State<'_, AppState>,
    delivery_key: String,
) -> Result<(), String> {
    state.reminders.mark_read(&delivery_key)
}

#[tauri::command]
pub(crate) fn reminder_permission_request(state: State<'_, AppState>) -> Result<String, String> {
    Ok(state.reminders.request_permission())
}

#[tauri::command]
pub(crate) fn reminder_test(state: State<'_, AppState>) -> Result<(), String> {
    state.reminders.test_notification()
}

#[cfg(test)]
mod tests {
    use super::*;
    use tauri_plugin_notification::PermissionState;

    #[test]
    fn permission_states_map_to_frontend_strings() {
        assert_eq!(permission_string(PermissionState::Granted), "granted");
        assert_eq!(permission_string(PermissionState::Denied), "denied");
        assert_eq!(permission_string(PermissionState::Prompt), "unknown");
        assert_eq!(
            permission_string(PermissionState::PromptWithRationale),
            "unknown"
        );
    }
}
