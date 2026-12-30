use planna_desktop_core::{
    AccountBinding, Change, NewProjectList, NewStep, NewTag, NewTask, StepPatchLocal, Store, StoreError, TaskPatch,
};

fn list(store: &Store) {
    store
        .upsert_list("list-inbox", "Inbox", "inbox", 1)
        .expect("list inserted");
}

fn task() -> NewTask {
    NewTask {
        id: "task-1".to_string(),
        list_id: "list-inbox".to_string(),
        title: "Write the offline slice".to_string(),
        time_zone: "Asia/Shanghai".to_string(),
        all_day: false,
        due_at: Some("2026-12-01T10:00:00Z".to_string()),
        due_local_date: None,
        start_at: None,
        priority: 0,
        reminder_at: None,
    }
}

fn task_count(store: &Store) -> i64 {
    store
        .pending_mutations(100)
        .map(|entries| entries.len() as i64)
        .unwrap_or(-1)
}

#[test]
fn create_task_writes_task_and_outbox_atomically() {
    let mut store = Store::open_in_memory().expect("store");
    list(&store);
    assert!(
        store
            .create_task(&task(), "mutation-1", "2026-11-12T00:00:00Z")
            .expect("created")
    );
    let tasks = store.tasks_for_list("list-inbox").expect("tasks");
    assert_eq!(tasks.len(), 1);
    assert_eq!(tasks[0].title, "Write the offline slice");
    assert_eq!(tasks[0].version, 1);
    assert!(tasks[0].deleted_at.is_none());
    let pending = store.pending_mutations(10).expect("pending");
    assert_eq!(pending.len(), 1);
    assert_eq!(pending[0].operation, "upsert");
    assert_eq!(pending[0].entity_id, "task-1");
    let payload: serde_json::Value =
        serde_json::from_str(&pending[0].payload).expect("payload json");
    assert_eq!(payload["title"], "Write the offline slice");
}

#[test]
fn duplicate_mutation_is_idempotent() {
    let mut store = Store::open_in_memory().expect("store");
    list(&store);
    assert!(
        store
            .create_task(&task(), "mutation-1", "2026-11-12T00:00:00Z")
            .expect("created")
    );
    assert!(
        !store
            .create_task(&task(), "mutation-1", "2026-11-12T00:00:01Z")
            .expect("replay")
    );
    assert_eq!(store.tasks_for_list("list-inbox").expect("tasks").len(), 1);
    assert_eq!(task_count(&store), 1);
}

#[test]
fn failed_validation_rolls_back_task_and_outbox() {
    let mut store = Store::open_in_memory().expect("store");
    list(&store);
    let invalid = NewTask {
        title: "   ".to_string(),
        ..task()
    };
    assert!(matches!(
        store.create_task(&invalid, "mutation-1", "2026-11-12T00:00:00Z"),
        Err(StoreError::Validation(_))
    ));
    assert!(
        store
            .tasks_for_list("list-inbox")
            .expect("tasks")
            .is_empty()
    );
    assert!(store.pending_mutations(10).expect("pending").is_empty());
}

#[test]
fn unknown_list_fails_foreign_key_and_rolls_back() {
    let mut store = Store::open_in_memory().expect("store");
    let orphan = NewTask {
        list_id: "missing".to_string(),
        ..task()
    };
    assert!(matches!(
        store.create_task(&orphan, "mutation-1", "2026-11-12T00:00:00Z"),
        Err(StoreError::Sqlite(_))
    ));
    assert!(store.pending_mutations(10).expect("pending").is_empty());
}

#[test]
fn update_checks_version_and_writes_outbox() {
    let mut store = Store::open_in_memory().expect("store");
    list(&store);
    store
        .create_task(&task(), "mutation-1", "2026-11-12T00:00:00Z")
        .expect("created");
    let patch = TaskPatch {
        title: Some("Renamed".to_string()),
        status: Some("in_progress".to_string()),
        priority: Some(2),
        ..Default::default()
    };
    assert!(
        store
            .update_task("task-1", &patch, 1, "mutation-2", "2026-11-12T00:01:00Z")
            .expect("updated")
    );
    let tasks = store.tasks_for_list("list-inbox").expect("tasks");
    assert_eq!(tasks[0].title, "Renamed");
    assert_eq!(tasks[0].status, "in_progress");
    assert_eq!(tasks[0].version, 2);
    let pending = store.pending_mutations(10).expect("pending");
    assert_eq!(pending.len(), 2);
    let payload: serde_json::Value =
        serde_json::from_str(&pending[1].payload).expect("payload json");
    assert_eq!(payload["version"], 2);
    assert!(matches!(
        store.update_task("task-1", &patch, 1, "mutation-3", "2026-11-12T00:02:00Z"),
        Err(StoreError::Conflict { server_version: 2 })
    ));
    assert!(
        !store
            .update_task("task-1", &patch, 2, "mutation-2", "2026-11-12T00:03:00Z")
            .expect("replay")
    );
    assert_eq!(store.pending_mutations(10).expect("pending").len(), 2);
}

#[test]
fn delete_task_soft_deletes_and_writes_tombstone_outbox() {
    let mut store = Store::open_in_memory().expect("store");
    list(&store);
    store
        .create_task(&task(), "mutation-1", "2026-11-12T00:00:00Z")
        .expect("created");
    assert!(matches!(
        store.delete_task("task-1", 99, "mutation-delete", "2026-11-12T00:01:00Z"),
        Err(StoreError::Conflict { server_version: 1 })
    ));
    assert_eq!(store.pending_mutations(10).expect("pending").len(), 1);
    assert!(
        store
            .delete_task("task-1", 1, "mutation-delete", "2026-11-12T00:01:00Z")
            .expect("deleted")
    );
    assert!(
        store
            .tasks_for_list("list-inbox")
            .expect("tasks")
            .is_empty()
    );
    let stored = store
        .task_by_id("task-1")
        .expect("task")
        .expect("soft-deleted row remains");
    assert!(stored.deleted_at.is_some());
    assert_eq!(stored.version, 2);
    let pending = store.pending_mutations(10).expect("pending");
    assert_eq!(pending.len(), 2);
    assert_eq!(pending[1].entity_type, "task");
    assert_eq!(pending[1].operation, "delete");
    assert_eq!(pending[1].base_version, 1);
    assert_eq!(pending[1].payload, "{}");
    assert!(
        !store
            .delete_task("task-1", 1, "mutation-delete", "2026-11-12T00:02:00Z")
            .expect("replay")
    );
    assert_eq!(store.pending_mutations(10).expect("pending").len(), 2);
    assert!(matches!(
        store.delete_task("task-1", 2, "mutation-delete-2", "2026-11-12T00:03:00Z"),
        Err(StoreError::Validation(_))
    ));
}

#[test]
fn outbox_failure_tracking_and_removal() {
    let mut store = Store::open_in_memory().expect("store");
    list(&store);
    store
        .create_task(&task(), "mutation-1", "2026-11-12T00:00:00Z")
        .expect("created");
    store
        .record_failure("mutation-1", "VERSION_CONFLICT")
        .expect("failure");
    let entries = store.pending_mutations(10).expect("pending");
    assert_eq!(entries[0].attempts, 1);
    assert_eq!(entries[0].last_error.as_deref(), Some("VERSION_CONFLICT"));
    store.remove_mutation("mutation-1").expect("removed");
    assert!(store.pending_mutations(10).expect("pending").is_empty());
}

#[test]
fn pull_applies_newer_versions_and_skips_stale_ones() {
    let mut store = Store::open_in_memory().expect("store");
    let change = |version: i64, title: &str| Change {
        entity_type: "task".to_string(),
        entity_id: "task-1".to_string(),
        operation: "upsert".to_string(),
        entity_version: version,
        payload: serde_json::json!({
            "id": "task-1",
            "list_id": "list-remote",
            "title": title,
            "status": "todo",
            "priority": 1,
            "all_day": false,
            "time_zone": "Asia/Shanghai",
            "due_at": null,
            "due_local_date": null,
            "version": version,
            "updated_at": "2026-11-12T00:00:00Z",
            "deleted_at": null
        })
        .to_string(),
    };
    let outcome = store.apply_pull(&[change(2, "From server")]).expect("pull");
    assert_eq!(outcome.applied, 1);
    assert_eq!(outcome.skipped_stale, 0);
    let tasks = store.tasks_for_list("list-remote").expect("tasks");
    assert_eq!(tasks[0].version, 2);

    let stale = store.apply_pull(&[change(1, "Older")]).expect("pull stale");
    assert_eq!(stale.applied, 0);
    assert_eq!(stale.skipped_stale, 1);
    assert_eq!(
        store.tasks_for_list("list-remote").expect("tasks")[0].title,
        "From server"
    );

    let deleted = Change {
        entity_type: "task".to_string(),
        entity_id: "task-1".to_string(),
        operation: "delete".to_string(),
        entity_version: 3,
        payload: serde_json::json!({
            "id": "task-1",
            "list_id": "list-remote",
            "title": "From server",
            "version": 3,
            "updated_at": "2026-11-12T00:00:02Z"
        })
        .to_string(),
    };
    let outcome = store.apply_pull(&[deleted]).expect("pull delete");
    assert_eq!(outcome.applied, 1);
    assert!(
        store
            .tasks_for_list("list-remote")
            .expect("tasks")
            .is_empty()
    );
}

#[test]
fn cursor_round_trips() {
    let store = Store::open_in_memory().expect("store");
    assert_eq!(store.cursor_value().expect("empty"), None);
    store.set_cursor_value("cursor-7").expect("cursor");
    assert_eq!(
        store.cursor_value().expect("cursor"),
        Some("cursor-7".to_string())
    );
}

#[test]
fn file_store_persists_across_reopen() {
    let directory = tempfile::tempdir().expect("tempdir");
    let path = directory.path().join("planna.db");
    {
        let mut store = Store::open(&path).expect("store");
        list(&store);
        store
            .create_task(&task(), "mutation-1", "2026-11-12T00:00:00Z")
            .expect("created");
        store.set_cursor_value("cursor-3").expect("cursor");
    }
    let store = Store::open(&path).expect("reopen");
    assert_eq!(store.tasks_for_list("list-inbox").expect("tasks").len(), 1);
    assert_eq!(
        store.cursor_value().expect("cursor"),
        Some("cursor-3".to_string())
    );
}

#[test]
fn lists_every_open_task_and_named_lists() {
    let mut store = Store::open_in_memory().expect("store");
    store
        .upsert_list("list-inbox", "收集箱", "inbox", 1)
        .expect("inbox");
    store
        .upsert_list("list-work", "工作", "custom", 1)
        .expect("work");
    assert!(store.tasks_all().expect("empty").is_empty());
    assert!(
        store
            .create_task(&task(), "mutation-1", "2026-11-12T00:00:00Z")
            .expect("created")
    );
    let all = store.tasks_all().expect("tasks");
    assert_eq!(all.len(), 1);
    assert_eq!(all[0].priority, 0);
    assert_eq!(all[0].due_at.as_deref(), Some("2026-12-01T10:00:00Z"));
    let lists = store.task_lists().expect("lists");
    assert_eq!(lists.len(), 2);
    assert!(lists.iter().any(|list| list.id == "list-inbox" && list.kind == "inbox"));
}


#[test]
fn creates_project_lists_with_fields_and_outbox() {
    let mut store = Store::open_in_memory().expect("store");
    store.upsert_list("list-inbox", "Inbox", "inbox", 1).expect("inbox");
    store
        .upsert_list("list-parent", "Parent", "custom", 1)
        .expect("parent");
    let project = NewProjectList {
        id: "list-project".to_string(),
        name: "  Project A  ".to_string(),
        description: "  Desc  ".to_string(),
        color: Some("#3B82F6".to_string()),
        icon: Some("briefcase".to_string()),
        parent_id: Some("list-parent".to_string()),
        layout: "card".to_string(),
        sort_order: 10.0,
    };
    assert!(store
        .create_project_list(&project, "mutation-list", "2026-12-07T10:00:00Z")
        .expect("created"));
    let stored = store
        .task_lists()
        .expect("lists")
        .into_iter()
        .find(|list| list.id == "list-project")
        .expect("project list");
    assert_eq!(stored.name, "Project A");
    assert_eq!(stored.description, "Desc");
    assert_eq!(stored.color.as_deref(), Some("#3B82F6"));
    assert_eq!(stored.icon.as_deref(), Some("briefcase"));
    assert_eq!(stored.parent_id.as_deref(), Some("list-parent"));
    assert_eq!(stored.layout, "card");
    assert_eq!(stored.sort_order, 10.0);
    assert!(!store
        .create_project_list(&project, "mutation-list", "2026-12-07T10:00:00Z")
        .expect("replay"));
    let pending = store.pending_mutations(10).expect("outbox");
    assert_eq!(pending.len(), 1);
    assert_eq!(pending[0].entity_type, "list");
    assert_eq!(pending[0].base_version, 0);
    assert!(pending[0].payload.contains("\"layout\":\"card\""));
    assert!(pending[0].payload.contains("\"sort_order\":10.0"));
    assert!(pending[0].payload.contains("\"icon\":\"briefcase\""));
    assert!(pending[0].payload.contains("\"parent_id\":\"list-parent\""));
    assert!(!pending[0].payload.contains("\"version\""));

    let invalid = NewProjectList {
        id: "list-child".to_string(),
        name: "Child".to_string(),
        description: String::new(),
        color: None,
        icon: None,
        parent_id: Some("list-inbox".to_string()),
        layout: "list".to_string(),
        sort_order: 0.0,
    };
    assert!(matches!(
        store.create_project_list(&invalid, "mutation-child", "2026-12-07T10:00:00Z"),
        Err(StoreError::Validation(_))
    ));
}

#[test]
fn applies_pulled_list_changes_and_tombstones() {
    let mut store = Store::open_in_memory().expect("store");
    let payload = serde_json::json!({
        "id": "list-remote",
        "name": "Remote",
        "kind": "custom",
        "description": "From server",
        "color": "#10B981",
        "parent_id": null,
        "layout": "table",
        "version": 1
    })
    .to_string();
    let change = Change {
        entity_type: "list".to_string(),
        entity_id: "list-remote".to_string(),
        operation: "upsert".to_string(),
        entity_version: 1,
        payload,
    };
    let outcome = store.apply_pull(&[change.clone()]).expect("pull");
    assert_eq!(outcome.applied, 1);
    let stored = store
        .task_lists()
        .expect("lists")
        .into_iter()
        .find(|list| list.id == "list-remote")
        .expect("remote list");
    assert_eq!(stored.layout, "table");
    assert_eq!(stored.color.as_deref(), Some("#10B981"));
    let stale = store.apply_pull(&[change]).expect("stale");
    assert_eq!(stale.skipped_stale, 1);

    let tombstone = Change {
        entity_type: "list".to_string(),
        entity_id: "list-remote".to_string(),
        operation: "delete".to_string(),
        entity_version: 2,
        payload: "{\"deleted_at\":\"2026-12-07T11:00:00Z\"}".to_string(),
    };
    let deleted = store.apply_pull(&[tombstone]).expect("delete");
    assert_eq!(deleted.applied, 1);
    assert!(!store
        .task_lists()
        .expect("lists")
        .iter()
        .any(|list| list.id == "list-remote"));
}

#[test]
fn updates_project_lists_and_deletes_only_empty_ones() {
    let mut store = Store::open_in_memory().expect("store");
    store.upsert_list("list-inbox", "Inbox", "inbox", 1).expect("inbox");
    let project = NewProjectList {
        id: "list-project".to_string(),
        name: "Project".to_string(),
        description: String::new(),
        color: None,
        icon: None,
        parent_id: None,
        layout: "list".to_string(),
        sort_order: 0.0,
    };
    assert!(store
        .create_project_list(&project, "mutation-create", "2026-12-07T10:00:00Z")
        .expect("created"));
    let updated = NewProjectList {
        name: "Updated".to_string(),
        description: "Changed".to_string(),
        color: Some("#10B981".to_string()),
        icon: Some("rocket".to_string()),
        layout: "calendar".to_string(),
        sort_order: -1.0,
        ..project
    };
    assert!(store
        .update_project_list(&updated, 1, "mutation-update", "2026-12-07T10:01:00Z")
        .expect("updated"));
    let stored = store
        .task_lists()
        .expect("lists")
        .into_iter()
        .find(|list| list.id == "list-project")
        .expect("project");
    assert_eq!(stored.name, "Updated");
    assert_eq!(stored.version, 2);
    assert_eq!(stored.layout, "calendar");
    assert_eq!(stored.sort_order, -1.0);
    let pending = store.pending_mutations(20).expect("outbox");
    let update = pending
        .iter()
        .find(|entry| entry.mutation_id == "mutation-update")
        .expect("update outbox");
    assert_eq!(update.entity_type, "list");
    assert_eq!(update.base_version, 1);
    assert!(update.payload.contains("\"sort_order\":-1.0"));

    let project_task = NewTask {
        id: "task-project".to_string(),
        list_id: "list-project".to_string(),
        title: "Project task".to_string(),
        time_zone: "Asia/Shanghai".to_string(),
        all_day: false,
        due_at: None,
        due_local_date: None,
        start_at: None,
        priority: 0,
        reminder_at: None,
    };
    store
        .create_task(&project_task, "mutation-task", "2026-12-07T10:02:00Z")
        .expect("task");
    assert!(matches!(
        store.delete_project_list("list-project", 2, "mutation-delete", "2026-12-07T10:03:00Z"),
        Err(StoreError::Validation("LIST_NOT_EMPTY"))
    ));

    let empty = NewProjectList {
        id: "list-empty".to_string(),
        name: "Empty".to_string(),
        description: String::new(),
        color: None,
        icon: None,
        parent_id: None,
        layout: "list".to_string(),
        sort_order: 1.0,
    };
    assert!(store
        .create_project_list(&empty, "mutation-empty", "2026-12-07T10:04:00Z")
        .expect("empty"));
    assert!(store
        .delete_project_list("list-empty", 1, "mutation-delete-empty", "2026-12-07T10:05:00Z")
        .expect("deleted"));
    assert!(!store
        .task_lists()
        .expect("lists")
        .iter()
        .any(|list| list.id == "list-empty"));
    let pending = store.pending_mutations(20).expect("outbox");
    let tombstone = pending
        .iter()
        .find(|entry| entry.mutation_id == "mutation-delete-empty")
        .expect("delete outbox");
    assert_eq!(tombstone.entity_type, "list");
    assert_eq!(tombstone.operation, "delete");
    assert_eq!(tombstone.base_version, 1);
}

#[test]
fn update_task_persists_due_date_and_reminder() {
    let mut store = Store::open_in_memory().expect("store");
    list(&store);
    store
        .create_task(&task(), "mutation-1", "2026-11-12T00:00:00Z")
        .expect("created");

    let patch = TaskPatch {
        description: Some("Meeting notes".to_string()),
        all_day: Some(true),
        due_local_date: Some(Some("2026-12-07".to_string())),
        reminder_at: Some(Some("2026-12-07T10:30:00Z".to_string())),
        ..Default::default()
    };
    assert!(store
        .update_task("task-1", &patch, 1, "mutation-2", "2026-11-12T00:01:00Z")
        .expect("updated"));
    let stored = store
        .task_by_id("task-1")
        .expect("task")
        .expect("exists");
    assert_eq!(stored.description, "Meeting notes");
    assert!(stored.all_day);
    assert!(stored.due_at.is_none());
    assert_eq!(stored.due_local_date.as_deref(), Some("2026-12-07"));
    assert_eq!(stored.reminder_at.as_deref(), Some("2026-12-07T10:30:00Z"));

    let clear = TaskPatch {
        all_day: Some(false),
        due_local_date: Some(None),
        reminder_at: Some(None),
        ..Default::default()
    };
    assert!(store
        .update_task("task-1", &clear, 2, "mutation-3", "2026-11-12T00:02:00Z")
        .expect("cleared"));
    let cleared = store
        .task_by_id("task-1")
        .expect("task")
        .expect("exists");
    assert!(!cleared.all_day);
    assert!(cleared.due_local_date.is_none());
    assert!(cleared.reminder_at.is_none());
}

#[test]
fn accepts_urgent_priority_and_rejects_out_of_range() {
    let mut store = Store::open_in_memory().expect("store");
    list(&store);
    let urgent = NewTask {
        id: "task-urgent".to_string(),
        priority: 4,
        ..task()
    };
    assert!(store
        .create_task(&urgent, "mutation-urgent", "2026-12-08T00:00:00Z")
        .expect("created"));
    let stored = store
        .task_by_id("task-urgent")
        .expect("task")
        .expect("exists");
    assert_eq!(stored.priority, 4);

    let invalid = NewTask {
        id: "task-invalid".to_string(),
        priority: 5,
        ..task()
    };
    assert!(matches!(
        store.create_task(&invalid, "mutation-invalid", "2026-12-08T00:01:00Z"),
        Err(StoreError::Validation(_))
    ));
}

#[test]
fn migrates_old_priority_check_to_five_levels() {
    let directory = tempfile::tempdir().expect("tempdir");
    let path = directory.path().join("planna.db");
    {
        let connection = rusqlite::Connection::open(&path).expect("legacy database");
        connection
            .execute_batch(
                r#"
                CREATE TABLE task_lists (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    kind TEXT NOT NULL,
                    version INTEGER NOT NULL CHECK (version >= 1),
                    deleted_at TEXT
                );
                CREATE TABLE tasks (
                    id TEXT PRIMARY KEY,
                    list_id TEXT NOT NULL REFERENCES task_lists(id),
                    title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 500),
                    description TEXT NOT NULL DEFAULT '',
                    status TEXT NOT NULL CHECK (status IN ('todo','in_progress','done','archived')),
                    priority INTEGER NOT NULL CHECK (priority BETWEEN 0 AND 3),
                    all_day INTEGER NOT NULL,
                    time_zone TEXT NOT NULL,
                    due_at TEXT,
                    due_local_date TEXT,
                    version INTEGER NOT NULL CHECK (version >= 1),
                    updated_at TEXT NOT NULL,
                    deleted_at TEXT
                );
                "#,
            )
            .expect("legacy schema");
    }

    let mut store = Store::open(&path).expect("migrated store");
    store
        .upsert_list("list-inbox", "Inbox", "inbox", 1)
        .expect("inbox");
    let urgent = NewTask {
        id: "task-urgent".to_string(),
        priority: 4,
        ..task()
    };
    assert!(store
        .create_task(&urgent, "mutation-urgent", "2026-12-08T00:00:00Z")
        .expect("urgent task"));
    let stored = store
        .task_by_id("task-urgent")
        .expect("task")
        .expect("exists");
    assert_eq!(stored.priority, 4);
}

#[test]
fn creates_updates_and_deletes_steps_with_outbox() {
    let mut store = Store::open_in_memory().expect("store");
    list(&store);
    store
        .create_task(&task(), "mutation-1", "2026-12-08T00:00:00Z")
        .expect("task");
    let step = NewStep {
        id: "step-1".to_string(),
        task_id: "task-1".to_string(),
        title: "First step".to_string(),
        position: 1.0,
        estimate_minutes: Some(15),
        reminder_at: Some("2026-12-08T09:00:00.000Z".to_string()),
    };
    assert!(store
        .create_step(&step, "mutation-2", "2026-12-08T00:01:00Z")
        .expect("created"));
    let steps = store.steps_for_task("task-1").expect("steps");
    assert_eq!(steps.len(), 1);
    assert_eq!(steps[0].title, "First step");
    assert!(!steps[0].is_done);
    assert_eq!(
        steps[0].reminder_at.as_deref(),
        Some("2026-12-08T09:00:00.000Z")
    );

    let patch = StepPatchLocal {
        is_done: Some(true),
        reminder_at: Some(Some("2026-12-08T10:00:00.000Z".to_string())),
        ..Default::default()
    };
    assert!(store
        .update_step("step-1", &patch, 1, "mutation-3", "2026-12-08T00:02:00Z")
        .expect("updated"));
    let updated = store
        .step_by_id("step-1")
        .expect("step")
        .expect("exists");
    assert!(updated.is_done);
    assert_eq!(
        updated.reminder_at.as_deref(),
        Some("2026-12-08T10:00:00.000Z")
    );
    assert_eq!(updated.version, 2);

    let clear_reminder = StepPatchLocal {
        reminder_at: Some(None),
        ..Default::default()
    };
    assert!(store
        .update_step("step-1", &clear_reminder, 2, "mutation-4", "2026-12-08T00:02:30Z")
        .expect("reminder cleared"));
    assert!(store
        .step_by_id("step-1")
        .expect("step")
        .expect("exists")
        .reminder_at
        .is_none());

    assert!(store
        .delete_step("step-1", 3, "mutation-5", "2026-12-08T00:03:00Z")
        .expect("deleted"));
    assert!(store.steps_for_task("task-1").expect("steps").is_empty());

    let pending = store.pending_mutations(20).expect("outbox");
    assert_eq!(pending.len(), 5);
    let step_mutations: Vec<_> = pending
        .iter()
        .filter(|entry| entry.entity_type == "step")
        .collect();
    assert_eq!(step_mutations.len(), 4);
    assert_eq!(step_mutations[0].base_version, 0);
    assert!(step_mutations[0].payload.contains("\"task_id\":\"task-1\""));
    assert!(!step_mutations[0].payload.contains("reminder_at"));
    assert_eq!(step_mutations[1].base_version, 1);
    assert_eq!(step_mutations[2].base_version, 2);
    assert_eq!(step_mutations[3].operation, "delete");
}

#[test]
fn pull_applies_step_upserts_and_tombstones() {
    let mut store = Store::open_in_memory().expect("store");
    store
        .apply_pull(&[Change {
            entity_type: "step".to_string(),
            entity_id: "step-remote".to_string(),
            operation: "upsert".to_string(),
            entity_version: 1,
            payload: serde_json::json!({
                "id": "step-remote",
                "task_id": "task-remote",
                "title": "Remote step",
                "is_done": false,
                "position": 2.0,
                "estimate_minutes": null,
                "version": 1
            })
            .to_string(),
        }])
        .expect("pull");
    let steps = store.steps_for_task("task-remote").expect("steps");
    assert_eq!(steps.len(), 1);
    assert_eq!(steps[0].title, "Remote step");

    store
        .apply_pull(&[Change {
            entity_type: "step".to_string(),
            entity_id: "step-remote".to_string(),
            operation: "delete".to_string(),
            entity_version: 2,
            payload: serde_json::json!({
                "id": "step-remote",
                "version": 2,
                "deleted_at": "2026-12-08T00:00:00Z"
            })
            .to_string(),
        }])
        .expect("tombstone");
    assert!(store.steps_for_task("task-remote").expect("steps").is_empty());
}

#[test]
fn creates_tags_and_assigns_them_to_tasks() {
    let mut store = Store::open_in_memory().expect("store");
    list(&store);
    store
        .create_task(&task(), "mutation-1", "2026-12-08T00:00:00Z")
        .expect("task");
    let tag = NewTag {
        id: "tag-1".to_string(),
        name: "Important".to_string(),
        description: "Needs attention".to_string(),
        color: "#3b82f6".to_string(),
    };
    assert!(store.create_tag(&tag, "2026-12-08T00:01:00Z").expect("tag"));
    let tags = store.tags().expect("tags");
    assert_eq!(tags.len(), 1);
    assert_eq!(tags[0].color, "#3B82F6");
    assert_eq!(tags[0].description, "Needs attention");

    let duplicate = NewTag {
        id: "tag-2".to_string(),
        name: "important".to_string(),
        ..tag.clone()
    };
    assert!(matches!(
        store.create_tag(&duplicate, "2026-12-08T00:02:00Z"),
        Err(StoreError::Validation(_))
    ));
    let invalid_color = NewTag {
        id: "tag-3".to_string(),
        name: "Bad color".to_string(),
        description: String::new(),
        color: "blue".to_string(),
    };
    assert!(matches!(
        store.create_tag(&invalid_color, "2026-12-08T00:03:00Z"),
        Err(StoreError::Validation(_))
    ));

    assert!(store
        .set_task_tags("task-1", &["tag-1".to_string()])
        .expect("assigned"));
    assert_eq!(store.tags_for_task("task-1").expect("task tags").len(), 1);
    assert_eq!(store.all_task_tags().expect("all task tags").len(), 1);

    assert!(store.set_task_tags("task-1", &[]).expect("cleared"));
    assert!(store.tags_for_task("task-1").expect("task tags").is_empty());
}

#[test]
fn update_task_supports_time_ranges() {
    let mut store = Store::open_in_memory().expect("store");
    list(&store);
    store
        .create_task(&task(), "mutation-1", "2026-12-08T00:00:00Z")
        .expect("created");

    let range = TaskPatch {
        all_day: Some(false),
        due_local_date: Some(None),
        start_at: Some(Some("2026-12-08T01:00:00Z".to_string())),
        due_at: Some(Some("2026-12-08T02:30:00Z".to_string())),
        ..Default::default()
    };
    assert!(store
        .update_task("task-1", &range, 1, "mutation-range", "2026-12-08T00:01:00Z")
        .expect("range"));
    let stored = store
        .task_by_id("task-1")
        .expect("task")
        .expect("exists");
    assert!(!stored.all_day);
    assert!(stored.due_local_date.is_none());
    assert_eq!(stored.start_at.as_deref(), Some("2026-12-08T01:00:00Z"));
    assert_eq!(stored.due_at.as_deref(), Some("2026-12-08T02:30:00Z"));

    let date_only = TaskPatch {
        all_day: Some(true),
        due_local_date: Some(Some("2026-12-09".to_string())),
        ..Default::default()
    };
    assert!(store
        .update_task("task-1", &date_only, 2, "mutation-date", "2026-12-08T00:02:00Z")
        .expect("date"));
    let stored = store
        .task_by_id("task-1")
        .expect("task")
        .expect("exists");
    assert!(stored.all_day);
    assert!(stored.start_at.is_none());
    assert!(stored.due_at.is_none());
    assert_eq!(stored.due_local_date.as_deref(), Some("2026-12-09"));
}

#[test]
fn local_meta_round_trips_and_overwrites() {
    let store = Store::open_in_memory().expect("store");
    assert_eq!(store.meta_value("window.preferences").expect("read"), None);
    store
        .set_meta_value("window.preferences", "{\"closeBehavior\":\"tray\"}")
        .expect("insert");
    assert_eq!(
        store.meta_value("window.preferences").expect("read").as_deref(),
        Some("{\"closeBehavior\":\"tray\"}")
    );
    store
        .set_meta_value("window.preferences", "{\"closeBehavior\":\"ask\"}")
        .expect("update");
    assert_eq!(
        store.meta_value("window.preferences").expect("read").as_deref(),
        Some("{\"closeBehavior\":\"ask\"}")
    );
}

#[test]
fn account_binding_is_persistent_and_rejects_another_user() {
    let mut store = Store::open_in_memory().expect("store");
    assert_eq!(store.account_binding().expect("initial binding"), None);

    let first = AccountBinding {
        user_id: "user-1".to_string(),
        email: "one@example.test".to_string(),
        nickname: "One".to_string(),
        updated_at: "1000".to_string(),
    };
    store.bind_account(&first).expect("bind first account");
    assert_eq!(store.account_binding().expect("binding"), Some(first.clone()));

    let renamed = AccountBinding {
        nickname: "One Renamed".to_string(),
        email: "one-new@example.test".to_string(),
        updated_at: "2000".to_string(),
        ..first
    };
    store.bind_account(&renamed).expect("update same account");
    assert_eq!(store.account_binding().expect("binding"), Some(renamed.clone()));

    let other = AccountBinding {
        user_id: "user-2".to_string(),
        email: "two@example.test".to_string(),
        nickname: "Two".to_string(),
        updated_at: "3000".to_string(),
    };
    assert!(matches!(
        store.bind_account(&other),
        Err(StoreError::AccountConflict)
    ));
    assert_eq!(store.account_binding().expect("binding"), Some(renamed));
}
