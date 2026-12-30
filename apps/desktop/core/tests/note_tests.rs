use planna_desktop_core::{Change, NewNote, NotePatch, Store, StoreError};

fn note() -> NewNote {
    NewNote {
        id: "note-1".to_string(),
        title: "Plan".to_string(),
        content: "Body".to_string(),
        task_id: Some("task-1".to_string()),
        ..NewNote::default()
    }
}

#[test]
fn create_note_writes_row_and_outbox_atomically() {
    let mut store = Store::open_in_memory().expect("store");
    assert!(
        store
            .create_note(&note(), "mutation-note-1", "2026-11-22T00:00:00Z")
            .expect("created")
    );
    let notes = store.notes().expect("notes");
    assert_eq!(notes.len(), 1);
    assert_eq!(notes[0].title, "Plan");
    assert_eq!(notes[0].task_id.as_deref(), Some("task-1"));
    assert_eq!(notes[0].version, 1);

    let pending = store.pending_mutations(10).expect("pending");
    assert_eq!(pending.len(), 1);
    assert_eq!(pending[0].entity_type, "note");
    assert_eq!(pending[0].operation, "upsert");
    assert_eq!(pending[0].base_version, 0);
    let payload: serde_json::Value = serde_json::from_str(&pending[0].payload).expect("payload");
    assert_eq!(payload["title"], "Plan");
    assert_eq!(payload["task_id"], "task-1");

    assert!(
        !store
            .create_note(&note(), "mutation-note-1", "2026-11-22T00:00:00Z")
            .expect("replay")
    );
    assert_eq!(store.notes().expect("notes").len(), 1);
    assert_eq!(store.pending_mutations(10).expect("pending").len(), 1);
}

#[test]
fn update_note_uses_version_guard_and_queues_sync_payload() {
    let mut store = Store::open_in_memory().expect("store");
    store
        .create_note(&note(), "mutation-note-1", "2026-11-22T00:00:00Z")
        .expect("created");
    let conflict = store
        .update_note(
            "note-1",
            &NotePatch {
                content: Some("Body 2".to_string()),
                ..NotePatch::default()
            },
            2,
            "mutation-note-2",
            "2026-11-22T00:01:00Z",
        )
        .expect_err("stale version");
    assert!(matches!(
        conflict,
        StoreError::Conflict { server_version: 1 }
    ));

    assert!(
        store
            .update_note(
                "note-1",
                &NotePatch {
                    content: Some("Body 2".to_string()),
                    ..NotePatch::default()
                },
                1,
                "mutation-note-2",
                "2026-11-22T00:01:00Z",
            )
            .expect("updated")
    );
    let notes = store.notes().expect("notes");
    assert_eq!(notes[0].content, "Body 2");
    assert_eq!(notes[0].version, 2);
    let pending = store.pending_mutations(10).expect("pending");
    assert_eq!(pending.len(), 2);
    assert_eq!(pending[1].base_version, 1);
}

#[test]
fn delete_note_queues_tombstone_and_hides_row() {
    let mut store = Store::open_in_memory().expect("store");
    store
        .create_note(&note(), "mutation-note-1", "2026-11-22T00:00:00Z")
        .expect("created");
    assert!(
        store
            .delete_note("note-1", 1, "mutation-note-2", "2026-11-22T00:02:00Z")
            .expect("deleted")
    );
    assert!(store.notes().expect("notes").is_empty());
    let pending = store.pending_mutations(10).expect("pending");
    assert_eq!(pending.len(), 2);
    assert_eq!(pending[1].operation, "delete");
    assert_eq!(pending[1].base_version, 1);
    assert_eq!(pending[1].payload, "{}");
}

#[test]
fn note_validation_rejects_empty_and_oversized_values() {
    let mut store = Store::open_in_memory().expect("store");
    let empty = NewNote {
        id: "note-empty".to_string(),
        title: "   ".to_string(),
        content: "".to_string(),
        task_id: None,
        ..NewNote::default()
    };
    assert!(matches!(
        store.create_note(&empty, "mutation-empty", "2026-11-22T00:00:00Z"),
        Err(StoreError::Validation(_))
    ));
    let long = NewNote {
        id: "note-long".to_string(),
        title: "a".repeat(201),
        content: "Body".to_string(),
        task_id: None,
        ..NewNote::default()
    };
    assert!(matches!(
        store.create_note(&long, "mutation-long", "2026-11-22T00:00:00Z"),
        Err(StoreError::Validation(_))
    ));
    assert!(store.notes().expect("notes").is_empty());
    assert!(store.pending_mutations(10).expect("pending").is_empty());
}

#[test]
fn apply_pull_upserts_notes_and_skips_stale_versions() {
    let mut store = Store::open_in_memory().expect("store");
    let change = Change {
        entity_type: "note".to_string(),
        entity_id: "note-remote".to_string(),
        operation: "upsert".to_string(),
        entity_version: 2,
        payload: serde_json::json!({
            "id": "note-remote",
            "title": "Remote",
            "content": "From server",
            "task_id": null,
            "version": 2,
            "created_at": "2026-11-20T00:00:00+00:00",
            "updated_at": "2026-11-22T00:00:00+00:00"
        })
        .to_string(),
    };
    let outcome = store
        .apply_pull(std::slice::from_ref(&change))
        .expect("pulled");
    assert_eq!(outcome.applied, 1);
    assert_eq!(store.notes().expect("notes")[0].title, "Remote");

    let stale = store.apply_pull(&[change]).expect("stale");
    assert_eq!(stale.applied, 0);
    assert_eq!(stale.skipped_stale, 1);
}

#[test]
fn apply_pull_note_tombstone_hides_the_row() {
    let mut store = Store::open_in_memory().expect("store");
    let upsert = Change {
        entity_type: "note".to_string(),
        entity_id: "note-remote".to_string(),
        operation: "upsert".to_string(),
        entity_version: 1,
        payload: serde_json::json!({
            "id": "note-remote",
            "title": "Remote",
            "content": "From server",
            "version": 1,
            "created_at": "2026-11-20T00:00:00+00:00",
            "updated_at": "2026-11-22T00:00:00+00:00"
        })
        .to_string(),
    };
    let delete = Change {
        entity_type: "note".to_string(),
        entity_id: "note-remote".to_string(),
        operation: "delete".to_string(),
        entity_version: 2,
        payload: serde_json::json!({
            "id": "note-remote",
            "version": 2,
            "deleted_at": "2026-11-22T01:00:00+00:00"
        })
        .to_string(),
    };
    store.apply_pull(&[upsert, delete]).expect("pulled");
    assert!(store.notes().expect("notes").is_empty());
}

#[test]
fn force_apply_snapshot_accepts_note_conflicts() {
    let mut store = Store::open_in_memory().expect("store");
    let payload = serde_json::json!({
        "id": "note-1",
        "title": "Server plan",
        "content": "Server body",
        "task_id": null,
        "version": 3,
        "created_at": "2026-11-20T00:00:00+00:00",
        "updated_at": "2026-11-22T00:00:00+00:00"
    })
    .to_string();
    store
        .force_apply_snapshot("note", "note-1", &payload, 3)
        .expect("server snapshot applied");
    let notes = store.notes().expect("notes");
    assert_eq!(notes.len(), 1);
    assert_eq!(notes[0].title, "Server plan");
    assert_eq!(notes[0].version, 3);

    let updated = serde_json::json!({
        "id": "note-1",
        "title": "Server plan v2",
        "content": "Server body",
        "task_id": null,
        "version": 4,
        "created_at": "2026-11-20T00:00:00+00:00",
        "updated_at": "2026-11-22T01:00:00+00:00"
    })
    .to_string();
    store
        .force_apply_snapshot("note", "note-1", &updated, 4)
        .expect("server snapshot replaced");
    assert_eq!(store.notes().expect("notes")[0].version, 4);
}

#[test]
fn notes_matching_searches_title_and_content_case_insensitively() {
    let mut store = Store::open_in_memory().expect("store");
    let first = NewNote {
        id: "note-alpha".to_string(),
        title: "Project Alpha".to_string(),
        content: "Launch checklist".to_string(),
        task_id: None,
        ..NewNote::default()
    };
    let second = NewNote {
        id: "note-beta".to_string(),
        title: "Meeting".to_string(),
        content: "Discuss ALPHA roadmap".to_string(),
        task_id: None,
        ..NewNote::default()
    };
    store
        .create_note(&first, "mutation-alpha", "2026-11-22T00:00:00Z")
        .expect("first");
    store
        .create_note(&second, "mutation-beta", "2026-11-22T00:01:00Z")
        .expect("second");
    let ids = store
        .notes_matching("alpha")
        .expect("search")
        .into_iter()
        .map(|note| note.id)
        .collect::<Vec<_>>();
    assert_eq!(ids.len(), 2);
    assert!(ids.contains(&"note-alpha".to_string()));
    assert!(ids.contains(&"note-beta".to_string()));
    assert_eq!(store.notes_matching("checklist").expect("search").len(), 1);
    assert!(store.notes_matching("missing").expect("search").is_empty());
    assert_eq!(store.notes_matching("   ").expect("all").len(), 2);
}

#[test]
fn note_folders_crud_and_local_only_note_assignment() {
    let mut store = Store::open_in_memory().expect("store");
    let root = store
        .create_note_folder("f-root", " 资料 ", None, "2026-12-19T00:00:00Z")
        .expect("root");
    assert_eq!(root.name, "资料");
    let child = store
        .create_note_folder("f-child", "项目", Some("f-root"), "2026-12-19T00:01:00Z")
        .expect("child");
    assert_eq!(child.parent_id.as_deref(), Some("f-root"));
    assert!(
        store
            .create_note_folder("f-bad", "x", Some("missing"), "now")
            .is_err()
    );
    assert!(
        store
            .create_note_folder("f-empty", "   ", None, "now")
            .is_err()
    );
    assert!(
        store
            .create_note_folder("f-root", "dup", None, "now")
            .is_err()
    );

    let note = NewNote {
        id: "n1".to_string(),
        title: "T".to_string(),
        content: "Body".to_string(),
        task_id: None,
        folder_id: Some("f-child".to_string()),
    };
    store
        .create_note(&note, "m1", "2026-12-19T00:02:00Z")
        .expect("note");
    let stored = &store.notes().expect("notes")[0];
    assert_eq!(stored.folder_id.as_deref(), Some("f-child"));
    let pending = store.pending_mutations(10).expect("pending");
    let payload: serde_json::Value = serde_json::from_str(&pending[0].payload).expect("payload");
    assert!(payload.get("folder_id").is_none());

    let missing_folder = NewNote {
        id: "n-bad".to_string(),
        title: "Bad".to_string(),
        content: "Body".to_string(),
        task_id: None,
        folder_id: Some("missing".to_string()),
    };
    assert!(store.create_note(&missing_folder, "m-bad", "now").is_err());

    let renamed = store
        .rename_note_folder("f-root", "知识库", "2026-12-19T00:03:00Z")
        .expect("renamed");
    assert_eq!(renamed.name, "知识库");

    // Moving a note updates folder_id only: version and outbox stay untouched.
    assert!(
        store
            .set_note_folder("n1", Some("f-root"))
            .expect("moved")
    );
    let moved = &store.notes().expect("notes")[0];
    assert_eq!(moved.folder_id.as_deref(), Some("f-root"));
    assert_eq!(moved.version, 1);
    assert_eq!(store.pending_mutations(10).expect("pending").len(), 1);
    assert!(store.set_note_folder("n1", Some("missing")).is_err());
    assert!(store.set_note_folder("missing", None).is_err());

    // Deleting a directory promotes its notes and child directories to its parent.
    assert!(
        store
            .set_note_folder("n1", Some("f-child"))
            .expect("moved back")
    );
    store.delete_note_folder("f-child").expect("delete");
    assert_eq!(store.note_folders().expect("folders").len(), 1);
    assert_eq!(
        store.notes().expect("notes")[0].folder_id.as_deref(),
        Some("f-root")
    );
    assert!(store.delete_note_folder("f-child").is_err());

    // A pulled server update rewrites title/content but keeps the local folder.
    let change = Change {
        entity_type: "note".to_string(),
        entity_id: "n1".to_string(),
        operation: "upsert".to_string(),
        entity_version: 2,
        payload: serde_json::json!({
            "id": "n1",
            "title": "Remote",
            "content": "Body",
            "task_id": null,
            "version": 2,
            "created_at": "2026-12-19T00:00:00Z",
            "updated_at": "2026-12-19T00:04:00Z",
            "deleted_at": null
        })
        .to_string(),
    };
    store.apply_pull(&[change]).expect("pull");
    let pulled = &store.notes().expect("notes")[0];
    assert_eq!(pulled.title, "Remote");
    assert_eq!(pulled.version, 2);
    assert_eq!(pulled.folder_id.as_deref(), Some("f-root"));
}

#[test]
fn trash_lists_soft_deleted_notes_and_restore_cancels_pending_delete() {
    let mut store = Store::open_in_memory().expect("store");
    store
        .create_note(&note(), "mutation-create", "2026-11-22T00:00:00Z")
        .expect("created");
    assert!(
        store
            .delete_note("note-1", 1, "mutation-delete", "2026-11-22T00:02:00Z")
            .expect("deleted")
    );
    assert!(store.notes().expect("notes").is_empty());
    let trash = store.trashed_notes().expect("trash");
    assert_eq!(trash.len(), 1);
    assert_eq!(trash[0].id, "note-1");
    assert_eq!(trash[0].version, 2);
    assert_eq!(trash[0].deleted_at.as_deref(), Some("2026-11-22T00:02:00Z"));
    assert_eq!(store.pending_mutations(10).expect("pending").len(), 2);

    assert!(
        store
            .restore_note("note-1", "mutation-restore", "2026-11-22T00:03:00Z")
            .expect("restored")
    );
    let notes = store.notes().expect("notes");
    assert_eq!(notes.len(), 1);
    assert_eq!(notes[0].version, 1);
    assert!(notes[0].deleted_at.is_none());
    assert!(store.trashed_notes().expect("trash").is_empty());
    let pending = store.pending_mutations(10).expect("pending");
    assert_eq!(pending.len(), 1);
    assert_eq!(pending[0].operation, "upsert");
    assert_eq!(pending[0].base_version, 0);
    assert!(store
        .restore_note("note-1", "mutation-restore-2", "2026-11-22T00:04:00Z")
        .is_err());
}

#[test]
fn restore_after_synced_delete_queues_upsert_from_deleted_version() {
    let mut store = Store::open_in_memory().expect("store");
    store
        .create_note(&note(), "mutation-create", "2026-11-22T00:00:00Z")
        .expect("created");
    store.remove_mutation("mutation-create").expect("synced create");
    assert!(
        store
            .delete_note("note-1", 1, "mutation-delete", "2026-11-22T00:02:00Z")
            .expect("deleted")
    );
    store.remove_mutation("mutation-delete").expect("synced delete");
    assert!(store.pending_mutations(10).expect("pending").is_empty());

    assert!(
        store
            .restore_note("note-1", "mutation-restore", "2026-11-22T00:03:00Z")
            .expect("restored")
    );
    let notes = store.notes().expect("notes");
    assert_eq!(notes.len(), 1);
    assert_eq!(notes[0].version, 3);
    assert!(notes[0].deleted_at.is_none());
    let pending = store.pending_mutations(10).expect("pending");
    assert_eq!(pending.len(), 1);
    assert_eq!(pending[0].operation, "upsert");
    assert_eq!(pending[0].base_version, 2);
    let payload: serde_json::Value = serde_json::from_str(&pending[0].payload).expect("payload");
    assert_eq!(payload["title"], "Plan");
    assert_eq!(payload["content"], "Body");
    assert_eq!(payload["task_id"], "task-1");
}

#[test]
fn purge_note_and_empty_trash_remove_rows_permanently() {
    let mut store = Store::open_in_memory().expect("store");
    store
        .create_note(&note(), "mutation-create", "2026-11-22T00:00:00Z")
        .expect("created");
    assert!(store.purge_note("note-1", 1).is_err());
    assert!(
        store
            .delete_note("note-1", 1, "mutation-delete", "2026-11-22T00:02:00Z")
            .expect("deleted")
    );
    assert!(matches!(
        store.purge_note("note-1", 1),
        Err(StoreError::Conflict { server_version: 2 })
    ));
    assert!(store.purge_note("note-1", 2).expect("purged"));
    assert!(store.trashed_notes().expect("trash").is_empty());
    assert!(store.notes().expect("notes").is_empty());
    assert!(store.purge_note("note-1", 2).is_err());
    assert!(store
        .pending_mutations(10)
        .expect("pending")
        .iter()
        .any(|entry| entry.operation == "delete"));
}

#[test]
fn restore_reparents_missing_folder_to_root() {
    let mut store = Store::open_in_memory().expect("store");
    store
        .create_note_folder("f-root", "资料", None, "2026-11-22T00:00:00Z")
        .expect("folder");
    let mut folder_note = note();
    folder_note.folder_id = Some("f-root".to_string());
    store
        .create_note(&folder_note, "mutation-create", "2026-11-22T00:00:00Z")
        .expect("created");
    assert!(
        store
            .delete_note("note-1", 1, "mutation-delete", "2026-11-22T00:02:00Z")
            .expect("deleted")
    );
    store.remove_mutation("mutation-delete").expect("synced delete");
    assert!(store.delete_note_folder("f-root").expect("folder removed"));
    store
        .restore_note("note-1", "mutation-restore", "2026-11-22T00:03:00Z")
        .expect("restored");
    assert_eq!(store.notes().expect("notes")[0].folder_id, None);
}


#[test]
fn empty_trash_purges_all_soft_deleted_rows() {
    let mut store = Store::open_in_memory().expect("store");
    let active = note();
    store
        .create_note(&active, "mutation-active", "2026-11-22T00:00:00Z")
        .expect("active note");
    let mut first = note();
    first.id = "note-trash-1".to_string();
    store
        .create_note(&first, "mutation-trash-1", "2026-11-22T00:01:00Z")
        .expect("trash 1");
    let mut second = note();
    second.id = "note-trash-2".to_string();
    store
        .create_note(&second, "mutation-trash-2", "2026-11-22T00:02:00Z")
        .expect("trash 2");
    store
        .delete_note("note-trash-1", 1, "mutation-delete-1", "2026-11-22T00:03:00Z")
        .expect("delete 1");
    store
        .delete_note("note-trash-2", 1, "mutation-delete-2", "2026-11-22T00:04:00Z")
        .expect("delete 2");
    assert_eq!(store.trashed_notes().expect("trash").len(), 2);
    assert_eq!(store.purge_trashed_notes().expect("emptied"), 2);
    assert!(store.trashed_notes().expect("trash").is_empty());
    let remaining = store.notes().expect("notes");
    assert_eq!(remaining.len(), 1);
    assert_eq!(remaining[0].id, "note-1");
}
