//! Planna desktop local store.
//!
//! Local SQLite is the UI single source of truth: every local mutation and its outbox
//! operation are written in one transaction (AGENTS.md invariant 6). The store never talks
//! to the network; the shell drains `outbox` through the sync API and applies pull changes.

pub mod reminder;
pub mod store;
pub mod sync;

pub use reminder::{
    EntityType, QuietHours, ReminderCandidate, ReminderDispatcher, ReminderEngine, ReminderError,
    ReminderEvent, ReminderItem, ReminderResult, ReminderSettings, ReminderSnapshot,
};
pub use store::{
    AccountBinding, Change, ConflictEntry, HabitPatchLocal, NewHabit, NewNote, NewProjectList, NewStep, NewTag,
    NewTask, NotePatch, OutboxEntry, PullOutcome, StepPatchLocal, Store, StoreError, StoredHabit,
    StoredHabitLog, StoredList, StoredNote, StoredNoteFolder, StoredStep, StoredTag, StoredTask,
    TaskPatch, TaskTag, default_goal_type, default_habit_icon,
};
pub use sync::{
    PullChange, PullResponse, PushMutation, PushRequest, PushResponse, PushResult, SyncOutcome,
    SyncTransport, TransportError, sync_once, sync_with_retry,
};
