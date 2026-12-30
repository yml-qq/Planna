use chrono::{DateTime, Utc};
use rusqlite::Connection;

use super::ReminderResult;
use super::db;
use super::model::{EntityType, ReminderCandidate};
use super::rules::{self, HabitOccurrence};

fn task_is_active(connection: &Connection, task_id: &str) -> ReminderResult<bool> {
    Ok(
        db::task_state_by_id(connection, task_id)?.is_some_and(|state| {
            !state.deleted && matches!(state.status.as_str(), "todo" | "in_progress")
        }),
    )
}

fn step_is_active(connection: &Connection, step_id: &str) -> ReminderResult<bool> {
    Ok(
        db::step_state_by_id(connection, step_id)?.is_some_and(|state| {
            !state.is_done
                && !state.deleted
                && !state.task_deleted
                && matches!(state.task_status.as_str(), "todo" | "in_progress")
        }),
    )
}

fn habit_is_active(connection: &Connection, habit_id: &str) -> ReminderResult<bool> {
    Ok(db::habit_by_id(connection, habit_id)?
        .is_some_and(|habit| habit.paused_at.is_none() && habit.deleted_at.is_none()))
}

fn habit_snooze_valid(
    connection: &Connection,
    habit_id: &str,
    now: DateTime<Utc>,
) -> ReminderResult<bool> {
    let Some(habit) = db::habit_by_id(connection, habit_id)? else {
        return Ok(false);
    };
    if habit.paused_at.is_some() || habit.deleted_at.is_some() {
        return Ok(false);
    }
    let Some((local_date, _)) = rules::local_parts(now, &habit.time_zone) else {
        return Ok(false);
    };
    let log = db::habit_log_for_date(connection, habit_id, &local_date)?;
    Ok(!rules::habit_log_blocks(
        habit.target_quantity,
        log.as_ref(),
    ))
}

pub fn build_candidates(
    connection: &Connection,
    now: DateTime<Utc>,
) -> ReminderResult<Vec<ReminderCandidate>> {
    let mut candidates = Vec::new();

    for row in db::task_reminder_rows(connection)? {
        let Some(scheduled_for) = rules::parse_instant(&row.reminder_at) else {
            continue;
        };
        let delivery_key = format!("task:{}:{}", row.id, rules::format_instant(scheduled_for));
        candidates.push(ReminderCandidate {
            delivery_key,
            entity_type: EntityType::Task,
            entity_id: row.id,
            parent_id: None,
            scheduled_for,
            title: "任务提醒".to_string(),
            body: row.title,
            habit_local: None,
            snooze_id: None,
        });
    }

    for row in db::step_reminder_rows(connection)? {
        let Some(scheduled_for) = rules::parse_instant(&row.reminder_at) else {
            continue;
        };
        let delivery_key = format!("step:{}:{}", row.id, rules::format_instant(scheduled_for));
        candidates.push(ReminderCandidate {
            delivery_key,
            entity_type: EntityType::Step,
            entity_id: row.id,
            parent_id: Some(row.task_id),
            scheduled_for,
            title: "子任务提醒".to_string(),
            body: format!("{} · {}", row.task_title, row.title),
            habit_local: None,
            snooze_id: None,
        });
    }

    for habit in db::habit_reminder_rows(connection)? {
        let occurrences: Vec<HabitOccurrence> = rules::habit_occurrences(&habit, now, 7);
        let Some(first) = occurrences.first() else {
            continue;
        };
        let Some(last) = occurrences.last() else {
            continue;
        };
        let logs =
            db::habit_logs_range(connection, &habit.id, &first.local_date, &last.local_date)?;
        let body = rules::habit_body(&habit);
        for occurrence in occurrences {
            if rules::habit_log_blocks(habit.target_quantity, logs.get(&occurrence.local_date)) {
                continue;
            }
            candidates.push(ReminderCandidate {
                delivery_key: format!(
                    "habit:{}:{}:{}",
                    habit.id, occurrence.local_date, occurrence.local_time
                ),
                entity_type: EntityType::Habit,
                entity_id: habit.id.clone(),
                parent_id: None,
                scheduled_for: occurrence.scheduled_for,
                title: "习惯打卡提醒".to_string(),
                body: body.clone(),
                habit_local: Some((occurrence.local_date, occurrence.local_time)),
                snooze_id: None,
            });
        }
    }

    for snooze in db::pending_snoozes(connection)? {
        let Some(fire_at) = rules::parse_instant(&snooze.fire_at) else {
            db::cancel_snooze(connection, &snooze.id)?;
            continue;
        };
        let valid = match snooze.entity_type {
            EntityType::Task => task_is_active(connection, &snooze.entity_id)?,
            EntityType::Step => step_is_active(connection, &snooze.entity_id)?,
            EntityType::Habit => habit_is_active(connection, &snooze.entity_id)?,
        };
        if !valid {
            db::cancel_snooze(connection, &snooze.id)?;
            continue;
        }
        candidates.push(ReminderCandidate {
            delivery_key: format!("snooze:{}", snooze.id),
            entity_type: snooze.entity_type,
            entity_id: snooze.entity_id,
            parent_id: snooze.parent_id,
            scheduled_for: fire_at,
            title: snooze.title,
            body: snooze.body,
            habit_local: None,
            snooze_id: Some(snooze.id),
        });
    }

    candidates.sort_by(|left, right| {
        left.scheduled_for
            .cmp(&right.scheduled_for)
            .then_with(|| left.delivery_key.cmp(&right.delivery_key))
    });
    Ok(candidates)
}

pub fn validate_candidate(
    connection: &Connection,
    candidate: &ReminderCandidate,
    now: DateTime<Utc>,
) -> ReminderResult<bool> {
    if let Some(snooze_id) = &candidate.snooze_id {
        let Some(snooze) = db::get_snooze(connection, snooze_id)? else {
            return Ok(false);
        };
        if snooze.status != "pending" {
            return Ok(false);
        }
        if rules::parse_instant(&snooze.fire_at) != Some(candidate.scheduled_for) {
            return Ok(false);
        }
        let entity_valid = match candidate.entity_type {
            EntityType::Task => task_is_active(connection, &candidate.entity_id)?,
            EntityType::Step => step_is_active(connection, &candidate.entity_id)?,
            EntityType::Habit => habit_snooze_valid(connection, &candidate.entity_id, now)?,
        };
        return Ok(entity_valid);
    }

    match candidate.entity_type {
        EntityType::Task => {
            let Some(state) = db::task_state_by_id(connection, &candidate.entity_id)? else {
                return Ok(false);
            };
            let reminder_matches = state
                .reminder_at
                .as_deref()
                .and_then(rules::parse_instant)
                .is_some_and(|instant| instant == candidate.scheduled_for);
            Ok(!state.deleted
                && matches!(state.status.as_str(), "todo" | "in_progress")
                && reminder_matches)
        }
        EntityType::Step => {
            let Some(state) = db::step_state_by_id(connection, &candidate.entity_id)? else {
                return Ok(false);
            };
            let reminder_matches = state
                .reminder_at
                .as_deref()
                .and_then(rules::parse_instant)
                .is_some_and(|instant| instant == candidate.scheduled_for);
            Ok(!state.is_done
                && !state.deleted
                && !state.task_deleted
                && matches!(state.task_status.as_str(), "todo" | "in_progress")
                && reminder_matches)
        }
        EntityType::Habit => {
            let Some((local_date, local_time)) = &candidate.habit_local else {
                return Ok(false);
            };
            let Some(habit) = db::habit_by_id(connection, &candidate.entity_id)? else {
                return Ok(false);
            };
            if habit.paused_at.is_some() || habit.deleted_at.is_some() {
                return Ok(false);
            }
            if habit.reminder_time.as_deref() != Some(local_time.as_str()) {
                return Ok(false);
            }
            let Some(date) = rules::parse_date(local_date) else {
                return Ok(false);
            };
            if !rules::habit_scheduled_on(&habit, date) {
                return Ok(false);
            }
            if rules::local_to_utc(&habit.time_zone, local_date, local_time)
                != Some(candidate.scheduled_for)
            {
                return Ok(false);
            }
            let log = db::habit_log_for_date(connection, &habit.id, local_date)?;
            Ok(!rules::habit_log_blocks(
                habit.target_quantity,
                log.as_ref(),
            ))
        }
    }
}
