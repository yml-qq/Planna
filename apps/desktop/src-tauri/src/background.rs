use std::sync::{Arc, Mutex};

use planna_desktop_core::Store;
use serde::{Deserialize, Serialize};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State, Wry};
use tauri_plugin_autostart::ManagerExt;

use crate::AppState;

const META_KEY: &str = "window.preferences";
const AUTOSTART_ARG: &str = "--autostart";
const CLOSE_REQUESTED_EVENT: &str = "window://close-requested";
const QUICK_ADD_EVENT: &str = "tray://quick-add";
const TRAY_ID: &str = "planna-tray";
const TRAY_MENU_SHOW: &str = "tray-show";
const TRAY_MENU_QUICK_ADD: &str = "tray-quick-add";
const TRAY_MENU_QUIT: &str = "tray-quit";

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum CloseBehavior {
    #[default]
    Tray,
    Quit,
    Ask,
}

fn default_auto_start_hidden() -> bool {
    true
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct WindowPrefs {
    #[serde(default)]
    close_behavior: CloseBehavior,
    #[serde(default = "default_auto_start_hidden")]
    auto_start_hidden: bool,
}

impl Default for WindowPrefs {
    fn default() -> Self {
        Self {
            close_behavior: CloseBehavior::Tray,
            auto_start_hidden: default_auto_start_hidden(),
        }
    }
}

impl WindowPrefs {
    fn from_stored(raw: Option<String>) -> Self {
        raw.and_then(|value| serde_json::from_str::<WindowPrefs>(&value).ok())
            .unwrap_or_default()
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct WindowSettingsDto {
    close_behavior: CloseBehavior,
    auto_start: bool,
    auto_start_hidden: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct WindowSettingsUpdate {
    close_behavior: CloseBehavior,
    auto_start: bool,
    auto_start_hidden: bool,
}

pub(crate) struct BackgroundState {
    prefs: Arc<Mutex<WindowPrefs>>,
    _tray: TrayIcon<Wry>,
}

impl BackgroundState {
    fn settings(&self, auto_start: bool) -> WindowSettingsDto {
        let prefs = self
            .prefs
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .clone();
        WindowSettingsDto {
            close_behavior: prefs.close_behavior,
            auto_start,
            auto_start_hidden: prefs.auto_start_hidden,
        }
    }
}

fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn hide_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.hide();
    }
}

/// Loads persisted window preferences, applies the startup visibility rule, installs the
/// tray icon and intercepts main-window close requests.
pub(crate) fn install(app: &tauri::App, store: &Store) -> Result<(), String> {
    let raw = store
        .meta_value(META_KEY)
        .map_err(|error| format!("cannot read window preferences: {error}"))?;
    let prefs = WindowPrefs::from_stored(raw);
    let prefs = Arc::new(Mutex::new(prefs));

    let handle = app.handle().clone();
    let window = app
        .get_webview_window("main")
        .ok_or_else(|| "main window unavailable".to_string())?;

    let launched_from_autostart = std::env::args().any(|arg| arg == AUTOSTART_ARG);
    let start_hidden = {
        let current = prefs
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .clone();
        launched_from_autostart && current.auto_start_hidden
    };
    if !start_hidden {
        show_main_window(&handle);
    }

    let show_item = MenuItem::with_id(&handle, TRAY_MENU_SHOW, "显示主窗口", true, None::<&str>)
        .map_err(|error| format!("cannot create tray menu item: {error}"))?;
    let quick_add_item =
        MenuItem::with_id(&handle, TRAY_MENU_QUICK_ADD, "快速添加任务", true, None::<&str>)
            .map_err(|error| format!("cannot create tray menu item: {error}"))?;
    let separator = PredefinedMenuItem::separator(&handle)
        .map_err(|error| format!("cannot create tray menu separator: {error}"))?;
    let quit_item = MenuItem::with_id(&handle, TRAY_MENU_QUIT, "退出 Planna", true, None::<&str>)
        .map_err(|error| format!("cannot create tray menu item: {error}"))?;
    let menu = Menu::with_items(&handle, &[&show_item, &quick_add_item, &separator, &quit_item])
        .map_err(|error| format!("cannot create tray menu: {error}"))?;
    let icon = handle
        .default_window_icon()
        .cloned()
        .ok_or_else(|| "application icon unavailable".to_string())?;

    let tray = TrayIconBuilder::with_id(TRAY_ID)
        .icon(icon)
        .tooltip("Planna 普拉清单")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            TRAY_MENU_SHOW => show_main_window(app),
            TRAY_MENU_QUICK_ADD => {
                show_main_window(app);
                let _ = app.emit(QUICK_ADD_EVENT, ());
            }
            TRAY_MENU_QUIT => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main_window(tray.app_handle());
            }
        })
        .build(&handle)
        .map_err(|error| format!("cannot create tray icon: {error}"))?;

    let close_prefs = Arc::clone(&prefs);
    let close_app = handle.clone();
    window.on_window_event(move |event| {
        let tauri::WindowEvent::CloseRequested { api, .. } = event else {
            return;
        };
        let behavior = close_prefs
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .close_behavior;
        match behavior {
            CloseBehavior::Tray => {
                api.prevent_close();
                hide_main_window(&close_app);
            }
            CloseBehavior::Quit => {
                api.prevent_close();
                close_app.exit(0);
            }
            CloseBehavior::Ask => {
                api.prevent_close();
                let _ = close_app.emit(CLOSE_REQUESTED_EVENT, ());
            }
        }
    });

    app.manage(BackgroundState {
        prefs,
        _tray: tray,
    });
    Ok(())
}

#[tauri::command]
pub(crate) fn window_settings_get(
    app: AppHandle,
    state: State<'_, BackgroundState>,
) -> Result<WindowSettingsDto, String> {
    let auto_start = app
        .autolaunch()
        .is_enabled()
        .map_err(|error| format!("cannot read autostart state: {error}"))?;
    Ok(state.settings(auto_start))
}

#[tauri::command]
pub(crate) fn window_settings_update(
    app: AppHandle,
    state: State<'_, AppState>,
    background: State<'_, BackgroundState>,
    settings: WindowSettingsUpdate,
) -> Result<WindowSettingsDto, String> {
    let manager = app.autolaunch();
    let currently_enabled = manager
        .is_enabled()
        .map_err(|error| format!("cannot read autostart state: {error}"))?;
    if settings.auto_start && !currently_enabled {
        manager
            .enable()
            .map_err(|error| format!("cannot enable autostart: {error}"))?;
    } else if !settings.auto_start && currently_enabled {
        manager
            .disable()
            .map_err(|error| format!("cannot disable autostart: {error}"))?;
    }

    let next = WindowPrefs {
        close_behavior: settings.close_behavior,
        auto_start_hidden: settings.auto_start_hidden,
    };
    let encoded = serde_json::to_string(&next)
        .map_err(|error| format!("cannot serialize window preferences: {error}"))?;
    {
        let store = state.store.lock().map_err(|_| "store lock poisoned")?;
        store
            .set_meta_value(META_KEY, &encoded)
            .map_err(|error| format!("cannot save window preferences: {error}"))?;
    }
    *background
        .prefs
        .lock()
        .unwrap_or_else(|error| error.into_inner()) = next.clone();

    let actual_auto_start = manager.is_enabled().unwrap_or(settings.auto_start);
    Ok(WindowSettingsDto {
        close_behavior: next.close_behavior,
        auto_start: actual_auto_start,
        auto_start_hidden: next.auto_start_hidden,
    })
}

#[tauri::command]
pub(crate) fn window_close_choice(app: AppHandle, action: String) -> Result<(), String> {
    match action.as_str() {
        "hide" => hide_main_window(&app),
        "quit" => app.exit(0),
        "cancel" => {}
        _ => return Err("INVALID_CLOSE_ACTION".to_string()),
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn window_prefs_default_to_tray_and_hidden_autostart() {
        let prefs = WindowPrefs::from_stored(None);
        assert_eq!(prefs.close_behavior, CloseBehavior::Tray);
        assert!(prefs.auto_start_hidden);
    }

    #[test]
    fn window_prefs_parse_stored_values() {
        let prefs = WindowPrefs::from_stored(Some(
            r#"{"closeBehavior":"ask","autoStartHidden":false}"#.to_string(),
        ));
        assert_eq!(prefs.close_behavior, CloseBehavior::Ask);
        assert!(!prefs.auto_start_hidden);

        let legacy = WindowPrefs::from_stored(Some(r#"{"closeBehavior":"quit"}"#.to_string()));
        assert_eq!(legacy.close_behavior, CloseBehavior::Quit);
        assert!(legacy.auto_start_hidden);
    }

    #[test]
    fn window_prefs_fall_back_on_corrupt_values() {
        let prefs = WindowPrefs::from_stored(Some("not json".to_string()));
        assert_eq!(prefs, WindowPrefs::default());
    }
}
