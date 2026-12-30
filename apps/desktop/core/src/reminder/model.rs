use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

use super::rules::is_valid_time;
use super::{ReminderError, ReminderResult};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum EntityType {
    Task,
    Step,
    Habit,
}

impl EntityType {
    pub fn as_str(self) -> &'static str {
        match self {
            EntityType::Task => "task",
            EntityType::Step => "step",
            EntityType::Habit => "habit",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "task" => Some(EntityType::Task),
            "step" => Some(EntityType::Step),
            "habit" => Some(EntityType::Habit),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct QuietHours {
    pub enabled: bool,
    pub start: String,
    pub end: String,
    pub mode: String,
}

impl Default for QuietHours {
    fn default() -> Self {
        Self {
            enabled: false,
            start: "22:00".to_string(),
            end: "07:00".to_string(),
            mode: "delay".to_string(),
        }
    }
}

impl QuietHours {
    pub fn validate(&self) -> ReminderResult<()> {
        if !is_valid_time(&self.start) || !is_valid_time(&self.end) {
            return Err(ReminderError::Validation(
                "quiet hours must use HH:MM".to_string(),
            ));
        }
        if !matches!(self.mode.as_str(), "delay" | "skip") {
            return Err(ReminderError::Validation(
                "quiet hours mode must be delay or skip".to_string(),
            ));
        }
        Ok(())
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ReminderSettings {
    pub system_notifications: bool,
    pub sound_enabled: bool,
    pub quiet_hours: QuietHours,
    pub catch_up_window_minutes: u32,
    pub snooze_presets: Vec<u32>,
}

impl Default for ReminderSettings {
    fn default() -> Self {
        Self {
            system_notifications: true,
            sound_enabled: true,
            quiet_hours: QuietHours::default(),
            catch_up_window_minutes: 24 * 60,
            snooze_presets: vec![10, 30, 60],
        }
    }
}

impl ReminderSettings {
    pub fn validate(&self) -> ReminderResult<()> {
        self.quiet_hours.validate()?;
        if !(5..=10_080).contains(&self.catch_up_window_minutes) {
            return Err(ReminderError::Validation(
                "catch-up window must be between 5 and 10080 minutes".to_string(),
            ));
        }
        if self.snooze_presets.is_empty()
            || self.snooze_presets.len() > 5
            || self
                .snooze_presets
                .iter()
                .any(|minutes| !(1..=1440).contains(minutes))
        {
            return Err(ReminderError::Validation(
                "snooze presets must contain 1 to 5 values between 1 and 1440".to_string(),
            ));
        }
        Ok(())
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReminderItem {
    pub delivery_key: String,
    pub entity_type: EntityType,
    pub entity_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parent_id: Option<String>,
    pub title: String,
    pub body: String,
    pub scheduled_for: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fired_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReminderEvent {
    #[serde(flatten)]
    pub item: ReminderItem,
    /// Where the reminder was presented: "popup" or "notification".
    pub presentation: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReminderSnapshot {
    pub settings: ReminderSettings,
    pub permission: String,
    pub items: Vec<ReminderItem>,
}

#[derive(Debug, Clone)]
pub struct ReminderCandidate {
    pub delivery_key: String,
    pub entity_type: EntityType,
    pub entity_id: String,
    pub parent_id: Option<String>,
    pub scheduled_for: DateTime<Utc>,
    pub title: String,
    pub body: String,
    pub habit_local: Option<(String, String)>,
    pub snooze_id: Option<String>,
}

impl ReminderCandidate {
    pub fn to_item(&self, fired_at: Option<String>) -> ReminderItem {
        ReminderItem {
            delivery_key: self.delivery_key.clone(),
            entity_type: self.entity_type,
            entity_id: self.entity_id.clone(),
            parent_id: self.parent_id.clone(),
            title: self.title.clone(),
            body: self.body.clone(),
            scheduled_for: super::rules::format_instant(self.scheduled_for),
            fired_at,
        }
    }
}

#[derive(Debug, Clone)]
pub struct DeliveryRow {
    pub delivery_key: String,
    pub entity_type: String,
    pub entity_id: String,
    pub parent_id: Option<String>,
    pub scheduled_for: String,
    pub deferred_until: Option<String>,
    pub status: String,
    pub attempts: i64,
    pub last_error: Option<String>,
    pub title: String,
    pub body: String,
    pub fired_at: Option<String>,
    pub presentation: Option<String>,
    pub read_at: Option<String>,
    pub dismissed_at: Option<String>,
}

#[derive(Debug, Clone)]
pub struct SnoozeRow {
    pub id: String,
    pub source_delivery_key: String,
    pub entity_type: EntityType,
    pub entity_id: String,
    pub parent_id: Option<String>,
    pub title: String,
    pub body: String,
    pub fire_at: String,
    pub status: String,
    pub created_at: String,
    pub delivered_at: Option<String>,
}

#[derive(Debug, Clone)]
pub struct HabitRow {
    pub id: String,
    pub title: String,
    pub schedule_type: String,
    pub weekdays: Option<Vec<i16>>,
    pub target_quantity: i64,
    pub time_zone: String,
    pub paused_at: Option<String>,
    pub deleted_at: Option<String>,
    pub goal_type: String,
    pub start_date: String,
    pub duration_days: Option<i64>,
    pub reminder_time: Option<String>,
}

#[derive(Debug, Clone)]
pub struct HabitLogState {
    pub quantity: i64,
    pub status: String,
}

#[derive(Debug, Clone)]
pub struct TaskReminderRow {
    pub id: String,
    pub title: String,
    pub reminder_at: String,
}

#[derive(Debug, Clone)]
pub struct StepReminderRow {
    pub id: String,
    pub task_id: String,
    pub task_title: String,
    pub title: String,
    pub reminder_at: String,
}

#[derive(Debug, Clone)]
pub struct TaskStateRow {
    pub status: String,
    pub deleted: bool,
    pub reminder_at: Option<String>,
    pub title: String,
}

#[derive(Debug, Clone)]
pub struct StepStateRow {
    pub title: String,
    pub is_done: bool,
    pub deleted: bool,
    pub reminder_at: Option<String>,
    pub task_title: String,
    pub task_status: String,
    pub task_deleted: bool,
}
