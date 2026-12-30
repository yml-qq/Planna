use std::collections::HashSet;
use std::path::Path;

use chrono::{DateTime, Duration, Utc};
use rusqlite::Connection;

use super::candidate;
use super::db;
use super::model::{EntityType, ReminderEvent, ReminderSettings, ReminderSnapshot, SnoozeRow};
use super::rules::{self, MAX_ATTEMPTS};
use super::{ReminderDispatcher, ReminderError, ReminderResult};

pub struct ReminderEngine {
    conn: Connection,
    settings: ReminderSettings,
    last_prune: Option<DateTime<Utc>>,
}

impl ReminderEngine {
    pub fn open(path: &Path) -> ReminderResult<Self> {
        let conn = db::open_connection(path)?;
        Self::from_connection(conn)
    }

    pub fn from_connection(conn: Connection) -> ReminderResult<Self> {
        db::ensure_schema(&conn)?;
        let settings = db::load_settings(&conn)?;
        Ok(Self {
            conn,
            settings,
            last_prune: None,
        })
    }

    #[cfg(test)]
    pub fn in_memory() -> ReminderResult<Self> {
        let conn = db::open_in_memory()?;
        Self::from_connection(conn)
    }

    pub fn settings(&self) -> &ReminderSettings {
        &self.settings
    }

    pub fn update_settings(&mut self, settings: ReminderSettings) -> ReminderResult<()> {
        settings.validate()?;
        db::save_settings(&self.conn, &settings)?;
        self.settings = settings;
        Ok(())
    }

    pub fn snapshot(&self, permission: &str) -> ReminderResult<ReminderSnapshot> {
        Ok(ReminderSnapshot {
            settings: self.settings.clone(),
            permission: permission.to_string(),
            items: db::pending_popup_items(&self.conn)?,
        })
    }

    pub fn mark_read(&mut self, delivery_key: &str, now: DateTime<Utc>) -> ReminderResult<()> {
        db::mark_dismissed(&self.conn, delivery_key, now)
    }

    pub fn snooze(
        &mut self,
        delivery_key: &str,
        minutes: u32,
        now: DateTime<Utc>,
    ) -> ReminderResult<()> {
        if !(1..=1440).contains(&minutes) {
            return Err(ReminderError::Validation(
                "snooze minutes must be between 1 and 1440".to_string(),
            ));
        }
        let Some(delivery) = db::get_delivery(&self.conn, delivery_key)? else {
            return Err(ReminderError::Validation("reminder not found".to_string()));
        };
        if delivery.status != "sent" {
            return Err(ReminderError::Validation(
                "reminder is not active".to_string(),
            ));
        }
        let Some(entity_type) = EntityType::parse(&delivery.entity_type) else {
            return Err(ReminderError::Validation(
                "invalid reminder entity".to_string(),
            ));
        };
        db::cancel_pending_snoozes_for_entity(&self.conn, entity_type, &delivery.entity_id)?;
        let snooze = SnoozeRow {
            id: uuid::Uuid::new_v4().to_string(),
            source_delivery_key: delivery.delivery_key.clone(),
            entity_type,
            entity_id: delivery.entity_id,
            parent_id: delivery.parent_id,
            title: delivery.title,
            body: delivery.body,
            fire_at: rules::format_instant(now + Duration::minutes(i64::from(minutes))),
            status: "pending".to_string(),
            created_at: rules::format_instant(now),
            delivered_at: None,
        };
        db::insert_snooze(&self.conn, &snooze)?;
        db::mark_dismissed(&self.conn, delivery_key, now)?;
        Ok(())
    }

    /// Processes due reminders and returns the next instant worth waking up for.
    pub fn tick(
        &mut self,
        dispatcher: &dyn ReminderDispatcher,
        now: DateTime<Utc>,
    ) -> ReminderResult<Option<DateTime<Utc>>> {
        db::recover_stale_claimed(&self.conn, now)?;
        if self
            .last_prune
            .is_none_or(|last| now - last >= Duration::hours(24))
        {
            db::prune_history(&self.conn, now)?;
            self.last_prune = Some(now);
        }

        let mut candidates = candidate::build_candidates(&self.conn, now)?;
        let mut seen: HashSet<String> = candidates
            .iter()
            .map(|candidate| candidate.delivery_key.clone())
            .collect();
        for pending in db::due_pending_candidates(&self.conn, now)? {
            if seen.insert(pending.delivery_key.clone()) {
                candidates.push(pending);
            }
        }
        candidates.sort_by(|left, right| {
            left.scheduled_for
                .cmp(&right.scheduled_for)
                .then_with(|| left.delivery_key.cmp(&right.delivery_key))
        });
        let catch_up = Duration::minutes(i64::from(self.settings.catch_up_window_minutes));
        let mut next_due: Option<DateTime<Utc>> = db::next_future_retry(&self.conn, now)?;

        for candidate in &candidates {
            if candidate.scheduled_for > now {
                min_assign(&mut next_due, candidate.scheduled_for);
                continue;
            }

            let existing = db::get_delivery(&self.conn, &candidate.delivery_key)?;
            if now - candidate.scheduled_for > catch_up {
                match &existing {
                    None => db::insert_skipped_if_absent(
                        &self.conn,
                        candidate,
                        now,
                        "outside catch-up window",
                    )?,
                    Some(row) if row.status != "sent" && row.status != "skipped" => {
                        db::mark_skipped(
                            &self.conn,
                            &candidate.delivery_key,
                            "outside catch-up window",
                            now,
                        )?;
                    }
                    _ => {}
                }
                if let Some(snooze_id) = &candidate.snooze_id {
                    db::cancel_snooze(&self.conn, snooze_id)?;
                }
                continue;
            }
            if let Some(row) = &existing {
                match row.status.as_str() {
                    "sent" | "skipped" | "claimed" => continue,
                    "failed" if row.attempts >= MAX_ATTEMPTS => continue,
                    "deferred" | "failed" => {
                        if let Some(until) =
                            row.deferred_until.as_deref().and_then(rules::parse_instant)
                            && until > now
                        {
                            min_assign(&mut next_due, until);
                            continue;
                        }
                    }
                    _ => continue,
                }
            }

            if !candidate::validate_candidate(&self.conn, candidate, now)? {
                if existing.is_some() {
                    db::mark_skipped(
                        &self.conn,
                        &candidate.delivery_key,
                        "entity no longer eligible",
                        now,
                    )?;
                }
                if let Some(snooze_id) = &candidate.snooze_id {
                    db::cancel_snooze(&self.conn, snooze_id)?;
                }
                continue;
            }

            if let Some(until) = rules::quiet_defer_until(now, &self.settings.quiet_hours) {
                if self.settings.quiet_hours.mode == "skip" {
                    if db::claim_delivery(&self.conn, candidate, now)? {
                        db::mark_skipped(&self.conn, &candidate.delivery_key, "quiet hours", now)?;
                    }
                    if let Some(snooze_id) = &candidate.snooze_id {
                        db::cancel_snooze(&self.conn, snooze_id)?;
                    }
                    continue;
                }
                if db::claim_delivery(&self.conn, candidate, now)? {
                    db::mark_deferred(&self.conn, &candidate.delivery_key, until, now)?;
                }
                min_assign(&mut next_due, until);
                continue;
            }

            if !db::claim_delivery(&self.conn, candidate, now)? {
                continue;
            }

            let item = candidate.to_item(Some(rules::format_instant(now)));
            let use_system = self.settings.system_notifications
                && dispatcher.permission_granted()
                && !dispatcher.window_focused();
            let mut delivered = false;
            let mut presentation = "popup";
            let mut fallback_error: Option<String> = None;

            if use_system {
                let notification_event = ReminderEvent {
                    item: item.clone(),
                    presentation: "notification".to_string(),
                };
                match dispatcher.send_system(&notification_event) {
                    Ok(()) => {
                        presentation = "notification";
                        delivered = true;
                    }
                    Err(error) => {
                        fallback_error = Some(error);
                    }
                }
            }

            if !delivered {
                presentation = "popup";
                let popup_event = ReminderEvent {
                    item: item.clone(),
                    presentation: "popup".to_string(),
                };
                match dispatcher.emit_fired(&popup_event) {
                    Ok(()) => {}
                    Err(error) => {
                        let attempts = db::get_delivery(&self.conn, &candidate.delivery_key)?
                            .map(|row| row.attempts)
                            .unwrap_or(0)
                            + 1;
                        let message = match fallback_error {
                            Some(previous) => format!("{previous}; {error}"),
                            None => error,
                        };
                        if attempts >= MAX_ATTEMPTS {
                            db::mark_failed(
                                &self.conn,
                                &candidate.delivery_key,
                                attempts,
                                &message,
                                None,
                                now,
                            )?;
                            if let Some(snooze_id) = &candidate.snooze_id {
                                db::cancel_snooze(&self.conn, snooze_id)?;
                            }
                        } else {
                            let until =
                                now + Duration::seconds(rules::retry_backoff_seconds(attempts));
                            db::mark_failed(
                                &self.conn,
                                &candidate.delivery_key,
                                attempts,
                                &message,
                                Some(until),
                                now,
                            )?;
                            min_assign(&mut next_due, until);
                        }
                        continue;
                    }
                }
            }

            db::mark_sent(
                &self.conn,
                &candidate.delivery_key,
                presentation,
                fallback_error.as_deref(),
                now,
            )?;
            if let Some(snooze_id) = &candidate.snooze_id {
                db::mark_snooze_fired(&self.conn, snooze_id, now)?;
            }
            if self.settings.sound_enabled
                && let Err(error) = dispatcher.play_sound()
            {
                eprintln!("reminder sound failed: {error}");
            }
        }

        Ok(next_due)
    }
}

fn min_assign(target: &mut Option<DateTime<Utc>>, value: DateTime<Utc>) {
    if target.is_none_or(|current| value < current) {
        *target = Some(value);
    }
}
