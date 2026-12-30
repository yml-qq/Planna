use super::model::ReminderEvent;

/// Platform bridge implemented by the Tauri shell and replaced by fakes in core tests.
pub trait ReminderDispatcher: Send + Sync {
    /// Whether the app window is currently visible and focused.
    fn window_focused(&self) -> bool;
    /// Whether the OS allows posting system notifications.
    fn permission_granted(&self) -> bool;
    /// Posts a native OS notification. Failures fall back to an in-app popup.
    fn send_system(&self, event: &ReminderEvent) -> Result<(), String>;
    /// Delivers an event to the Vue shell for the in-app popup queue.
    fn emit_fired(&self, event: &ReminderEvent) -> Result<(), String>;
    /// Plays the reminder alert sound when enabled in settings.
    fn play_sound(&self) -> Result<(), String> {
        Ok(())
    }
}
