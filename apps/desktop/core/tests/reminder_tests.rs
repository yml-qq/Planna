use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicUsize, Ordering};

use chrono::{DateTime, Duration, Local, Timelike, Utc};
use planna_desktop_core::reminder::{candidate, db, rules};
use planna_desktop_core::{
    NewHabit, NewTask, QuietHours, ReminderDispatcher, ReminderEngine, ReminderEvent,
    ReminderSettings, Store,
};
use tempfile::TempDir;

struct FakeDispatcher {
    focused: bool,
    permission: bool,
    system_fails: bool,
    emit_fails: bool,
    system: Mutex<Vec<ReminderEvent>>,
    popups: Mutex<Vec<ReminderEvent>>,
    system_calls: AtomicUsize,
    emit_calls: AtomicUsize,
    sound_calls: AtomicUsize,
}

impl FakeDispatcher {
    fn popup_focused() -> Self {
        Self {
            focused: true,
            permission: true,
            system_fails: false,
            emit_fails: false,
            system: Mutex::new(Vec::new()),
            popups: Mutex::new(Vec::new()),
            system_calls: AtomicUsize::new(0),
            emit_calls: AtomicUsize::new(0),
            sound_calls: AtomicUsize::new(0),
        }
    }

    fn popups(&self) -> Vec<ReminderEvent> {
        self.popups.lock().unwrap().clone()
    }

    fn system(&self) -> Vec<ReminderEvent> {
        self.system.lock().unwrap().clone()
    }
}

impl ReminderDispatcher for FakeDispatcher {
    fn window_focused(&self) -> bool {
        self.focused
    }

    fn permission_granted(&self) -> bool {
        self.permission
    }

    fn send_system(&self, event: &ReminderEvent) -> Result<(), String> {
        self.system_calls.fetch_add(1, Ordering::SeqCst);
        if self.system_fails {
            return Err("system notification failed".to_string());
        }
        self.system.lock().unwrap().push(event.clone());
        Ok(())
    }

    fn emit_fired(&self, event: &ReminderEvent) -> Result<(), String> {
        self.emit_calls.fetch_add(1, Ordering::SeqCst);
        if self.emit_fails {
            return Err("event emit failed".to_string());
        }
        self.popups.lock().unwrap().push(event.clone());
        Ok(())
    }

    fn play_sound(&self) -> Result<(), String> {
        self.sound_calls.fetch_add(1, Ordering::SeqCst);
        Ok(())
    }
}

fn temp_store() -> (TempDir, PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("planna.db");
    let store = Store::open(&path).unwrap();
    store
        .upsert_list("list-inbox", "收集箱", "inbox", 1)
        .unwrap();
    (dir, path)
}

fn seed_task(path: &Path, id: &str, title: &str, reminder_at: &str) {
    let mut store = Store::open(path).unwrap();
    let task = NewTask {
        id: id.to_string(),
        list_id: "list-inbox".to_string(),
        title: title.to_string(),
        time_zone: "Asia/Shanghai".to_string(),
        all_day: false,
        due_at: None,
        due_local_date: None,
        start_at: None,
        priority: 0,
        reminder_at: Some(reminder_at.to_string()),
    };
    store
        .create_task(&task, &format!("mut-task-{id}"), "2026-12-20T00:00:00Z")
        .unwrap();
}

fn seed_habit(path: &Path, id: &str, title: &str, time_zone: &str, reminder_time: &str) {
    let mut store = Store::open(path).unwrap();
    let habit = NewHabit {
        id: id.to_string(),
        title: title.to_string(),
        schedule_type: "daily".to_string(),
        weekdays: None,
        target_quantity: 1,
        unit: "count".to_string(),
        time_zone: time_zone.to_string(),
        icon: "📚".to_string(),
        goal_type: "once".to_string(),
        start_date: "2026-01-01".to_string(),
        duration_days: None,
        reminder_time: Some(reminder_time.to_string()),
        auto_log: true,
    };
    store
        .create_habit(&habit, &format!("mut-habit-{id}"), "2026-12-20T00:00:00Z")
        .unwrap();
}

fn at(text: &str) -> DateTime<Utc> {
    rules::parse_instant(text).unwrap()
}

#[test]
fn task_reminder_fires_once_and_mark_read_clears_snapshot() {
    let (_dir, path) = temp_store();
    seed_task(&path, "task-1", "写周报", "2026-12-20T10:00:00Z");
    let mut engine = ReminderEngine::open(&path).unwrap();
    let dispatcher = FakeDispatcher::popup_focused();
    let now = at("2026-12-20T10:00:05Z");

    engine.tick(&dispatcher, now).unwrap();
    let popups = dispatcher.popups();
    assert_eq!(popups.len(), 1);
    assert_eq!(popups[0].item.title, "任务提醒");
    assert_eq!(popups[0].item.body, "写周报");
    assert_eq!(popups[0].presentation, "popup");

    engine
        .tick(&dispatcher, now + Duration::seconds(30))
        .unwrap();
    assert_eq!(dispatcher.popups().len(), 1);

    let snapshot = engine.snapshot("granted").unwrap();
    assert_eq!(snapshot.permission, "granted");
    assert_eq!(snapshot.items.len(), 1);
    let key = snapshot.items[0].delivery_key.clone();

    engine.mark_read(&key, now + Duration::seconds(31)).unwrap();
    assert!(engine.snapshot("granted").unwrap().items.is_empty());
}

#[test]
fn completed_tasks_and_steps_are_skipped() {
    let (_dir, path) = temp_store();
    seed_task(&path, "task-1", "已完成任务", "2026-12-20T10:00:00Z");
    seed_task(&path, "task-2", "父任务", "2026-12-20T23:00:00Z");
    {
        let mut store = Store::open(&path).unwrap();
        let task = store.task_by_id("task-1").unwrap().unwrap();
        store
            .update_task(
                &task.id,
                &planna_desktop_core::TaskPatch {
                    status: Some("done".to_string()),
                    ..Default::default()
                },
                task.version,
                "mut-done",
                "2026-12-20T09:00:00Z",
            )
            .unwrap();
        store
            .create_step(
                &planna_desktop_core::NewStep {
                    id: "step-1".to_string(),
                    task_id: "task-2".to_string(),
                    title: "准备材料".to_string(),
                    position: 1.0,
                    estimate_minutes: None,
                    reminder_at: Some("2026-12-20T10:00:00Z".to_string()),
                },
                "mut-step-1",
                "2026-12-20T00:00:00Z",
            )
            .unwrap();
    }
    let mut engine = ReminderEngine::open(&path).unwrap();
    let dispatcher = FakeDispatcher::popup_focused();
    engine
        .tick(&dispatcher, at("2026-12-20T10:00:05Z"))
        .unwrap();
    let popups = dispatcher.popups();
    assert_eq!(popups.len(), 1);
    assert_eq!(popups[0].item.entity_id, "step-1");
    assert_eq!(popups[0].item.parent_id.as_deref(), Some("task-2"));
    assert_eq!(popups[0].item.body, "父任务 · 准备材料");
}

#[test]
fn catch_up_window_allows_recent_and_skips_stale_reminders() {
    let (_dir, path) = temp_store();
    seed_task(&path, "task-recent", "两小时前", "2026-12-20T08:00:00Z");
    seed_task(&path, "task-stale", "超过一天", "2026-12-19T08:30:00Z");
    let mut engine = ReminderEngine::open(&path).unwrap();
    let dispatcher = FakeDispatcher::popup_focused();
    let now = at("2026-12-20T10:00:05Z");

    engine.tick(&dispatcher, now).unwrap();
    let popups = dispatcher.popups();
    assert_eq!(popups.len(), 1);
    assert_eq!(popups[0].item.entity_id, "task-recent");

    engine
        .tick(&dispatcher, now + Duration::minutes(1))
        .unwrap();
    assert_eq!(dispatcher.popups().len(), 1);
}

#[test]
fn habit_reminder_respects_local_time_and_completion() {
    let (_dir, path) = temp_store();
    seed_habit(&path, "habit-due", "阅读", "Asia/Shanghai", "20:00");
    seed_habit(&path, "habit-done", "冥想", "Asia/Shanghai", "20:00");
    seed_habit(&path, "habit-quantity", "喝水", "Asia/Shanghai", "20:00");
    {
        let mut store = Store::open(&path).unwrap();
        store
            .upsert_habit_log(
                "habit-done",
                "2026-12-20",
                1,
                "done",
                "mut-log-done",
                "2026-12-20T08:00:00Z",
            )
            .unwrap();
        let quantity = store
            .habits()
            .unwrap()
            .into_iter()
            .find(|habit| habit.id == "habit-quantity")
            .unwrap();
        store
            .update_habit(
                &quantity.id,
                &planna_desktop_core::HabitPatchLocal {
                    goal_type: Some("quantity".to_string()),
                    target_quantity: Some(8),
                    ..Default::default()
                },
                "mut-quantity",
                "2026-12-20T08:00:00Z",
            )
            .unwrap();
        store
            .upsert_habit_log(
                "habit-quantity",
                "2026-12-20",
                3,
                "done",
                "mut-log-partial",
                "2026-12-20T08:05:00Z",
            )
            .unwrap();
    }
    let mut engine = ReminderEngine::open(&path).unwrap();
    let dispatcher = FakeDispatcher::popup_focused();
    let now = at("2026-12-20T12:00:05Z");

    engine.tick(&dispatcher, now).unwrap();
    let popups = dispatcher.popups();
    let ids: Vec<_> = popups
        .iter()
        .map(|event| event.item.entity_id.as_str())
        .collect();
    assert!(ids.contains(&"habit-due"));
    assert!(ids.contains(&"habit-quantity"));
    assert!(!ids.contains(&"habit-done"));
    let quantity = popups
        .iter()
        .find(|event| event.item.entity_id == "habit-quantity")
        .unwrap();
    assert_eq!(quantity.item.body, "喝水：今天的目标是 8 次");

    engine
        .tick(&dispatcher, now + Duration::seconds(20))
        .unwrap();
    assert_eq!(dispatcher.popups().len(), 2);
}

#[test]
fn habit_weekly_dst_gap_moves_forward() {
    let (_dir, path) = temp_store();
    {
        let mut store = Store::open(&path).unwrap();
        store
            .create_habit(
                &NewHabit {
                    id: "habit-dst".to_string(),
                    title: "周日冥想".to_string(),
                    schedule_type: "weekly".to_string(),
                    weekdays: Some(vec![7]),
                    target_quantity: 1,
                    unit: "count".to_string(),
                    time_zone: "America/New_York".to_string(),
                    icon: "🧘".to_string(),
                    goal_type: "once".to_string(),
                    start_date: "2026-01-01".to_string(),
                    duration_days: None,
                    reminder_time: Some("02:30".to_string()),
                    auto_log: true,
                },
                "mut-dst",
                "2026-01-01T00:00:00Z",
            )
            .unwrap();
    }
    let mut engine = ReminderEngine::open(&path).unwrap();
    let dispatcher = FakeDispatcher::popup_focused();
    engine
        .tick(&dispatcher, at("2026-03-08T07:30:10Z"))
        .unwrap();
    let popups = dispatcher.popups();
    assert_eq!(popups.len(), 1);
    assert_eq!(popups[0].item.entity_id, "habit-dst");
    assert_eq!(popups[0].item.scheduled_for, "2026-03-08T07:30:00.000Z");
}

#[test]
fn quiet_hours_defers_then_delivers_after_window() {
    let (_dir, path) = temp_store();
    let now = Utc::now();
    seed_task(
        &path,
        "task-quiet",
        "免打扰测试",
        &rules::format_instant(now - Duration::minutes(1)),
    );
    let local = now.with_timezone(&Local);
    let current = local.hour() * 60 + local.minute();
    let start = (current + 24 * 60 - 1) % (24 * 60);
    let end = (current + 1) % (24 * 60);
    let mut engine = ReminderEngine::open(&path).unwrap();
    engine
        .update_settings(ReminderSettings {
            quiet_hours: QuietHours {
                enabled: true,
                start: format!("{:02}:{:02}", start / 60, start % 60),
                end: format!("{:02}:{:02}", end / 60, end % 60),
                mode: "delay".to_string(),
            },
            ..Default::default()
        })
        .unwrap();
    let dispatcher = FakeDispatcher::popup_focused();

    let next = engine
        .tick(&dispatcher, now)
        .unwrap()
        .expect("deferred wake");
    assert!(next > now);
    assert!(dispatcher.popups().is_empty());
    assert!(engine.snapshot("granted").unwrap().items.is_empty());

    engine
        .tick(&dispatcher, next + Duration::seconds(1))
        .unwrap();
    assert_eq!(dispatcher.popups().len(), 1);
    assert_eq!(dispatcher.popups()[0].item.entity_id, "task-quiet");
}

#[test]
fn deferred_habit_reminder_is_delivered_after_local_midnight() {
    let (_dir, path) = temp_store();
    seed_habit(&path, "habit-quiet", "阅读", "Asia/Shanghai", "20:00");
    let due = at("2026-12-20T12:00:05Z");
    {
        let connection = db::open_connection(&path).unwrap();
        let candidates = candidate::build_candidates(&connection, due).unwrap();
        let target = candidates
            .into_iter()
            .find(|entry| entry.delivery_key == "habit:habit-quiet:2026-12-20:20:00")
            .expect("habit candidate");
        assert!(db::claim_delivery(&connection, &target, due).unwrap());
        db::mark_deferred(
            &connection,
            &target.delivery_key,
            at("2026-12-20T23:00:00Z"),
            due,
        )
        .unwrap();
    }
    let mut engine = ReminderEngine::open(&path).unwrap();
    let dispatcher = FakeDispatcher::popup_focused();

    engine
        .tick(&dispatcher, at("2026-12-20T22:59:59Z"))
        .unwrap();
    assert!(dispatcher.popups().is_empty());

    engine
        .tick(&dispatcher, at("2026-12-20T23:00:05Z"))
        .unwrap();
    let popups = dispatcher.popups();
    assert_eq!(popups.len(), 1);
    assert_eq!(popups[0].item.entity_id, "habit-quiet");
    assert!(popups[0].item.scheduled_for.starts_with("2026-12-20T12:00"));

    engine
        .tick(&dispatcher, at("2026-12-20T23:01:00Z"))
        .unwrap();
    assert_eq!(dispatcher.popups().len(), 1);
}

#[test]
fn snooze_creates_new_delivery_without_touching_task_reminder() {
    let (_dir, path) = temp_store();
    seed_task(&path, "task-snooze", "稍后提醒我", "2026-12-20T10:00:00Z");
    let mut engine = ReminderEngine::open(&path).unwrap();
    let dispatcher = FakeDispatcher::popup_focused();
    let t0 = at("2026-12-20T10:00:05Z");

    engine.tick(&dispatcher, t0).unwrap();
    let key = dispatcher.popups()[0].item.delivery_key.clone();
    engine.snooze(&key, 10, t0).unwrap();
    assert!(engine.snapshot("granted").unwrap().items.is_empty());

    engine.tick(&dispatcher, t0 + Duration::minutes(9)).unwrap();
    assert_eq!(dispatcher.popups().len(), 1);

    engine
        .tick(
            &dispatcher,
            t0 + Duration::minutes(10) + Duration::seconds(1),
        )
        .unwrap();
    let popups = dispatcher.popups();
    assert_eq!(popups.len(), 2);
    assert!(popups[1].item.delivery_key.starts_with("snooze:"));
    assert_eq!(popups[1].item.entity_id, "task-snooze");

    engine
        .tick(&dispatcher, t0 + Duration::minutes(11))
        .unwrap();
    assert_eq!(dispatcher.popups().len(), 2);

    let store = Store::open(&path).unwrap();
    let task = store.task_by_id("task-snooze").unwrap().unwrap();
    assert_eq!(task.reminder_at.as_deref(), Some("2026-12-20T10:00:00Z"));
}

#[test]
fn unfocused_uses_system_notification_and_falls_back_to_popup() {
    let (_dir, path) = temp_store();
    seed_task(&path, "task-sys", "系统通知", "2026-12-20T10:00:00Z");
    let mut engine = ReminderEngine::open(&path).unwrap();
    let mut dispatcher = FakeDispatcher::popup_focused();
    dispatcher.focused = false;
    engine
        .tick(&dispatcher, at("2026-12-20T10:00:05Z"))
        .unwrap();
    assert_eq!(dispatcher.system().len(), 1);
    assert!(dispatcher.popups().is_empty());
    assert_eq!(dispatcher.system()[0].presentation, "notification");

    let (_dir2, path2) = temp_store();
    seed_task(&path2, "task-fallback", "回退弹窗", "2026-12-20T10:00:00Z");
    let mut engine2 = ReminderEngine::open(&path2).unwrap();
    let mut fallback = FakeDispatcher::popup_focused();
    fallback.focused = false;
    fallback.system_fails = true;
    engine2.tick(&fallback, at("2026-12-20T10:00:05Z")).unwrap();
    assert_eq!(fallback.system_calls.load(Ordering::SeqCst), 1);
    assert_eq!(fallback.popups().len(), 1);
    assert_eq!(fallback.popups()[0].presentation, "popup");
}

#[test]
fn failed_dispatch_retries_with_backoff_and_stops_after_three_attempts() {
    let (_dir, path) = temp_store();
    seed_task(&path, "task-retry", "重试任务", "2026-12-20T10:00:00Z");
    let mut engine = ReminderEngine::open(&path).unwrap();
    let mut dispatcher = FakeDispatcher::popup_focused();
    dispatcher.emit_fails = true;
    let t0 = at("2026-12-20T10:00:05Z");

    let next = engine.tick(&dispatcher, t0).unwrap().unwrap();
    assert_eq!(next, t0 + Duration::seconds(30));
    assert_eq!(dispatcher.emit_calls.load(Ordering::SeqCst), 1);

    let next = engine
        .tick(&dispatcher, t0 + Duration::seconds(31))
        .unwrap()
        .unwrap();
    assert_eq!(next, t0 + Duration::seconds(31) + Duration::seconds(120));
    assert_eq!(dispatcher.emit_calls.load(Ordering::SeqCst), 2);

    let next = engine
        .tick(&dispatcher, next + Duration::seconds(1))
        .unwrap();
    assert!(next.is_none());
    assert_eq!(dispatcher.emit_calls.load(Ordering::SeqCst), 3);

    engine.tick(&dispatcher, t0 + Duration::hours(2)).unwrap();
    assert_eq!(dispatcher.emit_calls.load(Ordering::SeqCst), 3);
}

#[test]
fn settings_validate_and_persist_across_reopen() {
    let (_dir, path) = temp_store();
    {
        let mut engine = ReminderEngine::open(&path).unwrap();
        let invalid = ReminderSettings {
            snooze_presets: vec![],
            ..Default::default()
        };
        assert!(engine.update_settings(invalid).is_err());

        let settings = ReminderSettings {
            system_notifications: false,
            sound_enabled: false,
            quiet_hours: QuietHours {
                enabled: true,
                start: "23:00".to_string(),
                end: "06:30".to_string(),
                mode: "skip".to_string(),
            },
            catch_up_window_minutes: 720,
            snooze_presets: vec![5, 15],
        };
        engine.update_settings(settings.clone()).unwrap();
        assert_eq!(engine.settings(), &settings);
    }
    let reopened = ReminderEngine::open(&path).unwrap();
    assert!(!reopened.settings().system_notifications);
    assert!(!reopened.settings().sound_enabled);
    assert_eq!(reopened.settings().quiet_hours.start, "23:00");
    assert_eq!(reopened.settings().snooze_presets, vec![5, 15]);
}

#[test]
fn reminder_plays_sound_when_enabled_and_skips_when_disabled() {
    let (_dir, path) = temp_store();
    seed_task(&path, "task-sound-1", "第一件事", "2026-12-20T10:00:00Z");
    let mut engine = ReminderEngine::open(&path).unwrap();
    let dispatcher = FakeDispatcher::popup_focused();
    let now = at("2026-12-20T10:00:05Z");

    engine.tick(&dispatcher, now).unwrap();
    assert_eq!(dispatcher.sound_calls.load(Ordering::SeqCst), 1);

    engine
        .tick(&dispatcher, now + Duration::seconds(30))
        .unwrap();
    assert_eq!(dispatcher.sound_calls.load(Ordering::SeqCst), 1);

    engine
        .update_settings(ReminderSettings {
            sound_enabled: false,
            ..Default::default()
        })
        .unwrap();
    seed_task(&path, "task-sound-2", "第二件事", "2026-12-20T10:01:00Z");
    engine
        .tick(&dispatcher, at("2026-12-20T10:01:05Z"))
        .unwrap();
    assert_eq!(dispatcher.popups().len(), 2);
    assert_eq!(dispatcher.sound_calls.load(Ordering::SeqCst), 1);
}

#[test]
fn reminder_settings_default_sound_on_and_tolerate_missing_field() {
    let settings = ReminderSettings::default();
    assert!(settings.sound_enabled);

    let legacy: ReminderSettings = serde_json::from_str(
        r#"{"systemNotifications":false,"catchUpWindowMinutes":1440,"snoozePresets":[10]}"#,
    )
    .unwrap();
    assert!(!legacy.system_notifications);
    assert!(legacy.sound_enabled);
}
