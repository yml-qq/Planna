use std::collections::HashMap;
use std::path::Path;
use std::time::Duration as StdDuration;

use chrono::{DateTime, Duration, Utc};
use rusqlite::{Connection, OptionalExtension, params};

use super::model::{
    DeliveryRow, EntityType, HabitLogState, HabitRow, ReminderCandidate, ReminderItem,
    ReminderSettings, SnoozeRow, StepReminderRow, StepStateRow, TaskReminderRow, TaskStateRow,
};
use super::rules::{self, MAX_ATTEMPTS};
use super::{ReminderError, ReminderResult, SETTINGS_KEY};

const DELIVERY_COLUMNS: &str = "delivery_key, entity_type, entity_id, parent_id, scheduled_for, deferred_until, status, attempts, last_error, title, body, fired_at, presentation, read_at, dismissed_at";
const SNOOZE_COLUMNS: &str = "id, source_delivery_key, entity_type, entity_id, parent_id, title, body, fire_at, status, created_at, delivered_at";

pub fn open_connection(path: &Path) -> ReminderResult<Connection> {
    let connection = Connection::open(path)?;
    configure_connection(&connection)?;
    ensure_schema(&connection)?;
    Ok(connection)
}

#[cfg(test)]
pub fn open_in_memory() -> ReminderResult<Connection> {
    let connection = Connection::open_in_memory()?;
    configure_connection(&connection)?;
    ensure_schema(&connection)?;
    Ok(connection)
}

fn configure_connection(connection: &Connection) -> ReminderResult<()> {
    connection.busy_timeout(StdDuration::from_millis(2000))?;
    connection.execute_batch("PRAGMA foreign_keys = ON;")?;
    Ok(())
}

pub fn ensure_schema(connection: &Connection) -> rusqlite::Result<()> {
    connection.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS reminder_deliveries (
            delivery_key TEXT PRIMARY KEY,
            entity_type TEXT NOT NULL CHECK (entity_type IN ('task','step','habit')),
            entity_id TEXT NOT NULL,
            parent_id TEXT,
            scheduled_for TEXT NOT NULL,
            deferred_until TEXT,
            status TEXT NOT NULL CHECK (status IN ('claimed','deferred','sent','failed','skipped')),
            attempts INTEGER NOT NULL DEFAULT 0,
            last_error TEXT,
            title TEXT NOT NULL,
            body TEXT NOT NULL,
            fired_at TEXT,
            presentation TEXT,
            read_at TEXT,
            dismissed_at TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_reminder_deliveries_due
            ON reminder_deliveries(status, deferred_until, scheduled_for);
        CREATE INDEX IF NOT EXISTS idx_reminder_deliveries_center
            ON reminder_deliveries(fired_at, dismissed_at, read_at);
        CREATE TABLE IF NOT EXISTS reminder_snoozes (
            id TEXT PRIMARY KEY,
            source_delivery_key TEXT NOT NULL,
            entity_type TEXT NOT NULL CHECK (entity_type IN ('task','step','habit')),
            entity_id TEXT NOT NULL,
            parent_id TEXT,
            title TEXT NOT NULL,
            body TEXT NOT NULL,
            fire_at TEXT NOT NULL,
            status TEXT NOT NULL CHECK (status IN ('pending','fired','cancelled')),
            created_at TEXT NOT NULL,
            delivered_at TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_reminder_snoozes_due
            ON reminder_snoozes(status, fire_at);
        "#,
    )
}

pub fn load_settings(connection: &Connection) -> ReminderResult<ReminderSettings> {
    let raw: Option<String> = connection
        .query_row(
            "SELECT value FROM local_meta WHERE key = ?1",
            params![SETTINGS_KEY],
            |row| row.get(0),
        )
        .optional()?;
    let Some(raw) = raw else {
        return Ok(ReminderSettings::default());
    };
    match serde_json::from_str::<ReminderSettings>(&raw) {
        Ok(settings) if settings.validate().is_ok() => Ok(settings),
        _ => Ok(ReminderSettings::default()),
    }
}

pub fn save_settings(connection: &Connection, settings: &ReminderSettings) -> ReminderResult<()> {
    let value = serde_json::to_string(settings).map_err(|error| {
        ReminderError::Validation(format!("cannot serialize settings: {error}"))
    })?;
    connection.execute(
        "INSERT INTO local_meta(key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![SETTINGS_KEY, value],
    )?;
    Ok(())
}

fn map_delivery(row: &rusqlite::Row<'_>) -> rusqlite::Result<DeliveryRow> {
    Ok(DeliveryRow {
        delivery_key: row.get(0)?,
        entity_type: row.get(1)?,
        entity_id: row.get(2)?,
        parent_id: row.get(3)?,
        scheduled_for: row.get(4)?,
        deferred_until: row.get(5)?,
        status: row.get(6)?,
        attempts: row.get(7)?,
        last_error: row.get(8)?,
        title: row.get(9)?,
        body: row.get(10)?,
        fired_at: row.get(11)?,
        presentation: row.get(12)?,
        read_at: row.get(13)?,
        dismissed_at: row.get(14)?,
    })
}

pub fn get_delivery(
    connection: &Connection,
    delivery_key: &str,
) -> ReminderResult<Option<DeliveryRow>> {
    let sql = format!("SELECT {DELIVERY_COLUMNS} FROM reminder_deliveries WHERE delivery_key = ?1");
    Ok(connection
        .query_row(&sql, params![delivery_key], map_delivery)
        .optional()?)
}

pub fn claim_delivery(
    connection: &Connection,
    candidate: &ReminderCandidate,
    now: DateTime<Utc>,
) -> ReminderResult<bool> {
    let now_text = rules::format_instant(now);
    let scheduled_text = rules::format_instant(candidate.scheduled_for);
    if let Some(existing) = get_delivery(connection, &candidate.delivery_key)? {
        match existing.status.as_str() {
            "sent" | "skipped" | "claimed" => return Ok(false),
            "deferred" => {
                let due = existing
                    .deferred_until
                    .as_deref()
                    .and_then(rules::parse_instant)
                    .is_none_or(|until| until <= now);
                if !due {
                    return Ok(false);
                }
            }
            "failed" => {
                if existing.attempts >= MAX_ATTEMPTS {
                    return Ok(false);
                }
                let due = existing
                    .deferred_until
                    .as_deref()
                    .and_then(rules::parse_instant)
                    .is_none_or(|until| until <= now);
                if !due {
                    return Ok(false);
                }
            }
            _ => return Ok(false),
        }
        connection.execute(
            "UPDATE reminder_deliveries
             SET status = 'claimed', deferred_until = NULL, scheduled_for = ?2,
                 title = ?3, body = ?4, updated_at = ?5
             WHERE delivery_key = ?1",
            params![
                candidate.delivery_key,
                scheduled_text,
                candidate.title,
                candidate.body,
                now_text
            ],
        )?;
        return Ok(true);
    }
    connection.execute(
        "INSERT INTO reminder_deliveries(
            delivery_key, entity_type, entity_id, parent_id, scheduled_for, status,
            attempts, title, body, created_at, updated_at
         ) VALUES (?1, ?2, ?3, ?4, ?5, 'claimed', 0, ?6, ?7, ?8, ?8)",
        params![
            candidate.delivery_key,
            candidate.entity_type.as_str(),
            candidate.entity_id,
            candidate.parent_id,
            scheduled_text,
            candidate.title,
            candidate.body,
            now_text
        ],
    )?;
    Ok(true)
}

pub fn insert_skipped_if_absent(
    connection: &Connection,
    candidate: &ReminderCandidate,
    now: DateTime<Utc>,
    reason: &str,
) -> ReminderResult<()> {
    let now_text = rules::format_instant(now);
    connection.execute(
        "INSERT OR IGNORE INTO reminder_deliveries(
            delivery_key, entity_type, entity_id, parent_id, scheduled_for, status,
            attempts, last_error, title, body, created_at, updated_at
         ) VALUES (?1, ?2, ?3, ?4, ?5, 'skipped', 0, ?6, ?7, ?8, ?9, ?9)",
        params![
            candidate.delivery_key,
            candidate.entity_type.as_str(),
            candidate.entity_id,
            candidate.parent_id,
            rules::format_instant(candidate.scheduled_for),
            reason,
            candidate.title,
            candidate.body,
            now_text
        ],
    )?;
    Ok(())
}

pub fn mark_sent(
    connection: &Connection,
    delivery_key: &str,
    presentation: &str,
    fallback_error: Option<&str>,
    now: DateTime<Utc>,
) -> ReminderResult<()> {
    let now_text = rules::format_instant(now);
    connection.execute(
        "UPDATE reminder_deliveries
         SET status = 'sent', presentation = ?2, fired_at = ?3, updated_at = ?3,
             deferred_until = NULL, last_error = ?4
         WHERE delivery_key = ?1",
        params![delivery_key, presentation, now_text, fallback_error],
    )?;
    Ok(())
}

pub fn mark_failed(
    connection: &Connection,
    delivery_key: &str,
    attempts: i64,
    error: &str,
    defer_until: Option<DateTime<Utc>>,
    now: DateTime<Utc>,
) -> ReminderResult<()> {
    connection.execute(
        "UPDATE reminder_deliveries
         SET status = 'failed', attempts = ?2, last_error = ?3,
             deferred_until = ?4, updated_at = ?5
         WHERE delivery_key = ?1",
        params![
            delivery_key,
            attempts,
            error,
            defer_until.map(rules::format_instant),
            rules::format_instant(now)
        ],
    )?;
    Ok(())
}

pub fn mark_deferred(
    connection: &Connection,
    delivery_key: &str,
    until: DateTime<Utc>,
    now: DateTime<Utc>,
) -> ReminderResult<()> {
    connection.execute(
        "UPDATE reminder_deliveries
         SET status = 'deferred', deferred_until = ?2, updated_at = ?3
         WHERE delivery_key = ?1",
        params![
            delivery_key,
            rules::format_instant(until),
            rules::format_instant(now)
        ],
    )?;
    Ok(())
}

pub fn mark_skipped(
    connection: &Connection,
    delivery_key: &str,
    reason: &str,
    now: DateTime<Utc>,
) -> ReminderResult<()> {
    connection.execute(
        "UPDATE reminder_deliveries
         SET status = 'skipped', deferred_until = NULL, last_error = ?2, updated_at = ?3
         WHERE delivery_key = ?1 AND status != 'sent'",
        params![delivery_key, reason, rules::format_instant(now)],
    )?;
    Ok(())
}

pub fn mark_dismissed(
    connection: &Connection,
    delivery_key: &str,
    now: DateTime<Utc>,
) -> ReminderResult<()> {
    connection.execute(
        "UPDATE reminder_deliveries
         SET read_at = COALESCE(read_at, ?2), dismissed_at = COALESCE(dismissed_at, ?2),
             updated_at = ?2
         WHERE delivery_key = ?1",
        params![delivery_key, rules::format_instant(now)],
    )?;
    Ok(())
}

pub fn recover_stale_claimed(connection: &Connection, now: DateTime<Utc>) -> ReminderResult<()> {
    let now_text = rules::format_instant(now);
    let cutoff = rules::format_instant(now - Duration::minutes(2));
    connection.execute(
        "UPDATE reminder_deliveries
         SET attempts = attempts + 1,
             status = 'failed',
             last_error = 'stale claim',
             deferred_until = CASE WHEN attempts + 1 >= ?3 THEN NULL ELSE ?2 END,
             updated_at = ?2
         WHERE status = 'claimed' AND updated_at < ?1",
        params![cutoff, now_text, MAX_ATTEMPTS],
    )?;
    Ok(())
}

pub fn pending_popup_items(connection: &Connection) -> ReminderResult<Vec<ReminderItem>> {
    let mut statement = connection.prepare(
        "SELECT delivery_key, entity_type, entity_id, parent_id, title, body,
                scheduled_for, fired_at
         FROM reminder_deliveries
         WHERE status = 'sent' AND presentation = 'popup'
           AND read_at IS NULL AND dismissed_at IS NULL
         ORDER BY fired_at ASC, scheduled_for ASC
         LIMIT 20",
    )?;
    let rows = statement.query_map([], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, String>(2)?,
            row.get::<_, Option<String>>(3)?,
            row.get::<_, String>(4)?,
            row.get::<_, String>(5)?,
            row.get::<_, String>(6)?,
            row.get::<_, Option<String>>(7)?,
        ))
    })?;
    let mut items = Vec::new();
    for row in rows {
        let (delivery_key, entity_type, entity_id, parent_id, title, body, scheduled_for, fired_at) =
            row?;
        let Some(entity_type) = EntityType::parse(&entity_type) else {
            continue;
        };
        items.push(ReminderItem {
            delivery_key,
            entity_type,
            entity_id,
            parent_id,
            title,
            body,
            scheduled_for,
            fired_at,
        });
    }
    Ok(items)
}

pub fn next_future_retry(
    connection: &Connection,
    now: DateTime<Utc>,
) -> ReminderResult<Option<DateTime<Utc>>> {
    let now_text = rules::format_instant(now);
    let raw: Option<String> = connection
        .query_row(
            "SELECT deferred_until FROM reminder_deliveries
             WHERE status IN ('deferred','failed')
               AND deferred_until IS NOT NULL
               AND (status != 'failed' OR attempts < ?2)
               AND deferred_until > ?1
             ORDER BY deferred_until ASC LIMIT 1",
            params![now_text, MAX_ATTEMPTS],
            |row| row.get(0),
        )
        .optional()?;
    Ok(raw.as_deref().and_then(rules::parse_instant))
}

fn habit_local_from_key(delivery_key: &str) -> Option<(String, String)> {
    let rest = delivery_key.strip_prefix("habit:")?;
    // Key shape: habit:<id>:<YYYY-MM-DD>:<HH:MM>; HH:MM contains its own colon.
    let date_start = rest.len().checked_sub(16)?;
    let date = &rest[date_start..date_start + 10];
    let separator = &rest[date_start + 10..date_start + 11];
    let time = &rest[date_start + 11..];
    if separator != ":" || !rest[..date_start].ends_with(':') {
        return None;
    }
    rules::parse_date(date)?;
    if !rules::is_valid_time(time) {
        return None;
    }
    Some((date.to_string(), time.to_string()))
}

/// Rebuilds candidates for deferred or retryable failed deliveries that are due again. This
/// covers habit occurrences deferred across the local midnight boundary, which are no longer
/// generated by the normal today+7-day candidate scan.
pub fn due_pending_candidates(
    connection: &Connection,
    now: DateTime<Utc>,
) -> ReminderResult<Vec<ReminderCandidate>> {
    let mut statement = connection.prepare(
        "SELECT delivery_key, entity_type, entity_id, parent_id, scheduled_for, title, body
         FROM reminder_deliveries
         WHERE status IN ('deferred','failed')
           AND (status = 'deferred' OR attempts < ?2)
           AND (deferred_until IS NULL OR deferred_until <= ?1)
         ORDER BY scheduled_for ASC, delivery_key ASC",
    )?;
    let rows = statement.query_map(params![rules::format_instant(now), MAX_ATTEMPTS], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, String>(2)?,
            row.get::<_, Option<String>>(3)?,
            row.get::<_, String>(4)?,
            row.get::<_, String>(5)?,
            row.get::<_, String>(6)?,
        ))
    })?;
    let mut candidates = Vec::new();
    for row in rows {
        let (delivery_key, entity_type, entity_id, parent_id, scheduled_for, title, body) = row?;
        let Some(entity_type) = EntityType::parse(&entity_type) else {
            continue;
        };
        let Some(scheduled_for) = rules::parse_instant(&scheduled_for) else {
            continue;
        };
        let snooze_id = delivery_key.strip_prefix("snooze:").map(str::to_string);
        let habit_local = if entity_type == EntityType::Habit && snooze_id.is_none() {
            habit_local_from_key(&delivery_key)
        } else {
            None
        };
        candidates.push(ReminderCandidate {
            delivery_key,
            entity_type,
            entity_id,
            parent_id,
            scheduled_for,
            title,
            body,
            habit_local,
            snooze_id,
        });
    }
    Ok(candidates)
}

pub fn prune_history(connection: &Connection, now: DateTime<Utc>) -> ReminderResult<()> {
    let cutoff = rules::format_instant(now - Duration::days(90));
    connection.execute(
        "DELETE FROM reminder_deliveries
         WHERE (read_at IS NOT NULL OR dismissed_at IS NOT NULL) AND updated_at < ?1",
        params![cutoff],
    )?;
    connection.execute(
        "DELETE FROM reminder_snoozes WHERE status != 'pending' AND created_at < ?1",
        params![cutoff],
    )?;
    Ok(())
}

fn parse_weekdays(raw: Option<String>) -> Option<Vec<i16>> {
    raw.and_then(|value| serde_json::from_str::<Vec<i16>>(&value).ok())
}

fn map_snooze(row: &rusqlite::Row<'_>) -> rusqlite::Result<SnoozeRow> {
    Ok(SnoozeRow {
        id: row.get(0)?,
        source_delivery_key: row.get(1)?,
        entity_type: EntityType::parse(&row.get::<_, String>(2)?).unwrap_or(EntityType::Task),
        entity_id: row.get(3)?,
        parent_id: row.get(4)?,
        title: row.get(5)?,
        body: row.get(6)?,
        fire_at: row.get(7)?,
        status: row.get(8)?,
        created_at: row.get(9)?,
        delivered_at: row.get(10)?,
    })
}

pub fn pending_snoozes(connection: &Connection) -> ReminderResult<Vec<SnoozeRow>> {
    let sql = format!(
        "SELECT {SNOOZE_COLUMNS} FROM reminder_snoozes WHERE status = 'pending' ORDER BY fire_at ASC"
    );
    let mut statement = connection.prepare(&sql)?;
    let rows = statement.query_map([], map_snooze)?;
    let mut snoozes = Vec::new();
    for row in rows {
        snoozes.push(row?);
    }
    Ok(snoozes)
}

pub fn get_snooze(connection: &Connection, id: &str) -> ReminderResult<Option<SnoozeRow>> {
    let sql = format!("SELECT {SNOOZE_COLUMNS} FROM reminder_snoozes WHERE id = ?1");
    Ok(connection
        .query_row(&sql, params![id], map_snooze)
        .optional()?)
}

pub fn insert_snooze(connection: &Connection, snooze: &SnoozeRow) -> ReminderResult<()> {
    connection.execute(
        "INSERT INTO reminder_snoozes(
            id, source_delivery_key, entity_type, entity_id, parent_id, title, body,
            fire_at, status, created_at, delivered_at
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
        params![
            snooze.id,
            snooze.source_delivery_key,
            snooze.entity_type.as_str(),
            snooze.entity_id,
            snooze.parent_id,
            snooze.title,
            snooze.body,
            snooze.fire_at,
            snooze.status,
            snooze.created_at,
            snooze.delivered_at
        ],
    )?;
    Ok(())
}

pub fn cancel_snooze(connection: &Connection, id: &str) -> ReminderResult<()> {
    connection.execute(
        "UPDATE reminder_snoozes SET status = 'cancelled' WHERE id = ?1 AND status = 'pending'",
        params![id],
    )?;
    Ok(())
}

pub fn cancel_pending_snoozes_for_entity(
    connection: &Connection,
    entity_type: EntityType,
    entity_id: &str,
) -> ReminderResult<()> {
    connection.execute(
        "UPDATE reminder_snoozes SET status = 'cancelled'
         WHERE entity_type = ?1 AND entity_id = ?2 AND status = 'pending'",
        params![entity_type.as_str(), entity_id],
    )?;
    Ok(())
}

pub fn mark_snooze_fired(
    connection: &Connection,
    id: &str,
    now: DateTime<Utc>,
) -> ReminderResult<()> {
    connection.execute(
        "UPDATE reminder_snoozes SET status = 'fired', delivered_at = ?2 WHERE id = ?1",
        params![id, rules::format_instant(now)],
    )?;
    Ok(())
}

pub fn task_reminder_rows(connection: &Connection) -> ReminderResult<Vec<TaskReminderRow>> {
    let mut statement = connection.prepare(
        "SELECT id, title, reminder_at FROM tasks
         WHERE deleted_at IS NULL AND reminder_at IS NOT NULL
           AND status IN ('todo','in_progress')
         ORDER BY id",
    )?;
    let rows = statement.query_map([], |row| {
        Ok(TaskReminderRow {
            id: row.get(0)?,
            title: row.get(1)?,
            reminder_at: row.get(2)?,
        })
    })?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

pub fn step_reminder_rows(connection: &Connection) -> ReminderResult<Vec<StepReminderRow>> {
    let mut statement = connection.prepare(
        "SELECT s.id, s.task_id, t.title, s.title, s.reminder_at
         FROM task_steps s JOIN tasks t ON t.id = s.task_id
         WHERE s.deleted_at IS NULL AND s.is_done = 0 AND s.reminder_at IS NOT NULL
           AND t.deleted_at IS NULL AND t.status IN ('todo','in_progress')
         ORDER BY s.id",
    )?;
    let rows = statement.query_map([], |row| {
        Ok(StepReminderRow {
            id: row.get(0)?,
            task_id: row.get(1)?,
            task_title: row.get(2)?,
            title: row.get(3)?,
            reminder_at: row.get(4)?,
        })
    })?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

const HABIT_COLUMNS: &str = "id, title, schedule_type, weekdays, target_quantity, time_zone, paused_at, deleted_at, goal_type, start_date, duration_days, reminder_time";

fn map_habit(row: &rusqlite::Row<'_>) -> rusqlite::Result<HabitRow> {
    let weekdays: Option<String> = row.get(3)?;
    Ok(HabitRow {
        id: row.get(0)?,
        title: row.get(1)?,
        schedule_type: row.get(2)?,
        weekdays: parse_weekdays(weekdays),
        target_quantity: row.get(4)?,
        time_zone: row.get(5)?,
        paused_at: row.get(6)?,
        deleted_at: row.get(7)?,
        goal_type: row.get(8)?,
        start_date: row.get(9)?,
        duration_days: row.get(10)?,
        reminder_time: row.get(11)?,
    })
}

pub fn habit_reminder_rows(connection: &Connection) -> ReminderResult<Vec<HabitRow>> {
    let sql = format!(
        "SELECT {HABIT_COLUMNS} FROM habits
         WHERE deleted_at IS NULL AND paused_at IS NULL AND reminder_time IS NOT NULL
         ORDER BY id"
    );
    let mut statement = connection.prepare(&sql)?;
    let rows = statement.query_map([], map_habit)?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

pub fn habit_by_id(connection: &Connection, id: &str) -> ReminderResult<Option<HabitRow>> {
    let sql = format!("SELECT {HABIT_COLUMNS} FROM habits WHERE id = ?1");
    Ok(connection
        .query_row(&sql, params![id], map_habit)
        .optional()?)
}

pub fn habit_logs_range(
    connection: &Connection,
    habit_id: &str,
    from: &str,
    to: &str,
) -> ReminderResult<HashMap<String, HabitLogState>> {
    let mut statement = connection.prepare(
        "SELECT log_date, quantity, status FROM habit_logs
         WHERE habit_id = ?1 AND log_date BETWEEN ?2 AND ?3",
    )?;
    let rows = statement.query_map(params![habit_id, from, to], |row| {
        Ok((
            row.get::<_, String>(0)?,
            HabitLogState {
                quantity: row.get(1)?,
                status: row.get(2)?,
            },
        ))
    })?;
    let mut logs = HashMap::new();
    for row in rows {
        let (date, state) = row?;
        logs.insert(date, state);
    }
    Ok(logs)
}

pub fn habit_log_for_date(
    connection: &Connection,
    habit_id: &str,
    date: &str,
) -> ReminderResult<Option<HabitLogState>> {
    Ok(connection
        .query_row(
            "SELECT quantity, status FROM habit_logs WHERE habit_id = ?1 AND log_date = ?2",
            params![habit_id, date],
            |row| {
                Ok(HabitLogState {
                    quantity: row.get(0)?,
                    status: row.get(1)?,
                })
            },
        )
        .optional()?)
}

pub fn task_state_by_id(connection: &Connection, id: &str) -> ReminderResult<Option<TaskStateRow>> {
    Ok(connection
        .query_row(
            "SELECT status, deleted_at, reminder_at, title FROM tasks WHERE id = ?1",
            params![id],
            |row| {
                Ok(TaskStateRow {
                    status: row.get(0)?,
                    deleted: row.get::<_, Option<String>>(1)?.is_some(),
                    reminder_at: row.get(2)?,
                    title: row.get(3)?,
                })
            },
        )
        .optional()?)
}

pub fn step_state_by_id(connection: &Connection, id: &str) -> ReminderResult<Option<StepStateRow>> {
    Ok(connection
        .query_row(
            "SELECT s.title, s.is_done, s.deleted_at, s.reminder_at,
                    t.title, t.status, t.deleted_at
             FROM task_steps s JOIN tasks t ON t.id = s.task_id
             WHERE s.id = ?1",
            params![id],
            |row| {
                Ok(StepStateRow {
                    title: row.get(0)?,
                    is_done: row.get::<_, i64>(1)? != 0,
                    deleted: row.get::<_, Option<String>>(2)?.is_some(),
                    reminder_at: row.get(3)?,
                    task_title: row.get(4)?,
                    task_status: row.get(5)?,
                    task_deleted: row.get::<_, Option<String>>(6)?.is_some(),
                })
            },
        )
        .optional()?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::reminder::model::EntityType;
    use crate::reminder::rules;

    fn candidate() -> ReminderCandidate {
        ReminderCandidate {
            delivery_key: "task:t1:2026-12-20T10:00:00.000Z".to_string(),
            entity_type: EntityType::Task,
            entity_id: "t1".to_string(),
            parent_id: None,
            scheduled_for: rules::parse_instant("2026-12-20T10:00:00Z").unwrap(),
            title: "任务提醒".to_string(),
            body: "写周报".to_string(),
            habit_local: None,
            snooze_id: None,
        }
    }

    #[test]
    fn stale_claimed_delivery_is_recovered_for_retry() {
        let connection = open_in_memory().unwrap();
        let start = rules::parse_instant("2026-12-20T10:00:00Z").unwrap();
        assert!(claim_delivery(&connection, &candidate(), start).unwrap());
        recover_stale_claimed(&connection, start + Duration::seconds(61)).unwrap();
        let row = get_delivery(&connection, &candidate().delivery_key)
            .unwrap()
            .unwrap();
        assert_eq!(row.status, "claimed");

        recover_stale_claimed(&connection, start + Duration::seconds(181)).unwrap();
        let row = get_delivery(&connection, &candidate().delivery_key)
            .unwrap()
            .unwrap();
        assert_eq!(row.status, "failed");
        assert_eq!(row.attempts, 1);
        assert_eq!(row.last_error.as_deref(), Some("stale claim"));
        assert!(claim_delivery(&connection, &candidate(), start + Duration::seconds(182)).unwrap());
    }

    #[test]
    fn history_prune_removes_only_dismissed_old_deliveries() {
        let connection = open_in_memory().unwrap();
        let start = rules::parse_instant("2026-12-20T10:00:00Z").unwrap();
        assert!(claim_delivery(&connection, &candidate(), start).unwrap());
        mark_sent(&connection, &candidate().delivery_key, "popup", None, start).unwrap();
        mark_dismissed(&connection, &candidate().delivery_key, start).unwrap();
        prune_history(&connection, start + Duration::days(89)).unwrap();
        assert!(
            get_delivery(&connection, &candidate().delivery_key)
                .unwrap()
                .is_some()
        );
        prune_history(&connection, start + Duration::days(91)).unwrap();
        assert!(
            get_delivery(&connection, &candidate().delivery_key)
                .unwrap()
                .is_none()
        );
    }
}
