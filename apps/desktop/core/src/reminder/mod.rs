//! Local reminder scheduling engine.
//!
//! The engine owns its own SQLite connection (WAL + busy timeout) so reminder ticks are
//! isolated from the Tauri commands' main `Mutex<Store>` lock. Delivery records and snoozes
//! are device-local and never written to the sync outbox.

pub mod candidate;
pub mod db;
pub mod dispatcher;
pub mod engine;
pub mod model;
pub mod rules;

use std::fmt;

pub use dispatcher::ReminderDispatcher;
pub use engine::ReminderEngine;
pub use model::{
    EntityType, QuietHours, ReminderCandidate, ReminderEvent, ReminderItem, ReminderSettings,
    ReminderSnapshot,
};

pub const SETTINGS_KEY: &str = "reminder.settings.v1";

#[derive(Debug)]
pub enum ReminderError {
    Sqlite(rusqlite::Error),
    Validation(String),
    Time(String),
}

impl fmt::Display for ReminderError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            ReminderError::Sqlite(err) => write!(f, "sqlite: {err}"),
            ReminderError::Validation(message) => write!(f, "validation: {message}"),
            ReminderError::Time(message) => write!(f, "time: {message}"),
        }
    }
}

impl std::error::Error for ReminderError {}

impl From<rusqlite::Error> for ReminderError {
    fn from(value: rusqlite::Error) -> Self {
        ReminderError::Sqlite(value)
    }
}

impl From<jiff::Error> for ReminderError {
    fn from(value: jiff::Error) -> Self {
        ReminderError::Time(value.to_string())
    }
}

pub type ReminderResult<T> = Result<T, ReminderError>;
