mod background;
mod reminder;
mod session;

use std::path::Path;
use std::sync::{Arc, Mutex};

use planna_desktop_core::{
    HabitPatchLocal, NewHabit, NewNote, NewProjectList, NewStep, NewTag, NewTask, NotePatch,
    OutboxEntry, PullResponse, PushRequest, PushResponse, StepPatchLocal, Store, StoredHabit,
    StoredHabitLog, StoredList, StoredNote, StoredNoteFolder, StoredStep, StoredTag, StoredTask, SyncOutcome,
    SyncTransport, TaskPatch, TaskTag, TransportError, sync_with_retry,
};
use serde::{Deserialize, Serialize};
use session::{AuthTokens, AuthUser, SessionDto, SessionManager};
use tauri::{Manager, State};
use tauri_plugin_dialog::DialogExt;

pub(crate) struct AppState {
    pub(crate) store: Mutex<Store>,
    pub(crate) reminders: Arc<reminder::ReminderHost>,
    pub(crate) session: Arc<SessionManager>,
}

#[derive(Serialize)]
struct TaskDto {
    id: String,
    list_id: String,
    title: String,
    description: String,
    status: String,
    version: i64,
    priority: i64,
    all_day: bool,
    time_zone: String,
    due_at: Option<String>,
    due_local_date: Option<String>,
    start_at: Option<String>,
    reminder_at: Option<String>,
}

impl From<StoredTask> for TaskDto {
    fn from(task: StoredTask) -> Self {
        TaskDto {
            id: task.id,
            list_id: task.list_id,
            title: task.title,
            description: task.description,
            status: task.status,
            version: task.version,
            priority: task.priority,
            all_day: task.all_day,
            time_zone: task.time_zone,
            due_at: task.due_at,
            due_local_date: task.due_local_date,
            start_at: task.start_at,
            reminder_at: task.reminder_at,
        }
    }
}

#[derive(Debug, Serialize, Deserialize)]
struct StepDto {
    id: String,
    task_id: String,
    title: String,
    is_done: bool,
    position: f64,
    estimate_minutes: Option<i64>,
    reminder_at: Option<String>,
    version: i64,
}

impl From<StoredStep> for StepDto {
    fn from(step: StoredStep) -> Self {
        StepDto {
            id: step.id,
            task_id: step.task_id,
            title: step.title,
            is_done: step.is_done,
            position: step.position,
            estimate_minutes: step.estimate_minutes,
            reminder_at: step.reminder_at,
            version: step.version,
        }
    }
}

#[derive(Debug, Serialize, Deserialize)]
struct TagDto {
    id: String,
    name: String,
    description: String,
    color: String,
    version: i64,
}

impl From<StoredTag> for TagDto {
    fn from(tag: StoredTag) -> Self {
        TagDto {
            id: tag.id,
            name: tag.name,
            description: tag.description,
            color: tag.color,
            version: tag.version,
        }
    }
}

#[derive(Serialize)]
struct TaskListDto {
    id: String,
    name: String,
    kind: String,
    version: i64,
    description: String,
    color: Option<String>,
    icon: Option<String>,
    parent_id: Option<String>,
    layout: String,
    sort_order: f64,
}

impl From<StoredList> for TaskListDto {
    fn from(list: StoredList) -> Self {
        TaskListDto {
            id: list.id,
            name: list.name,
            kind: list.kind,
            version: list.version,
            description: list.description,
            color: list.color,
            icon: list.icon,
            parent_id: list.parent_id,
            layout: list.layout,
            sort_order: list.sort_order,
        }
    }
}

#[derive(Serialize)]
struct OutboxDto {
    mutation_id: String,
    entity_type: String,
    entity_id: String,
    operation: String,
    payload: String,
    attempts: i64,
}

impl From<OutboxEntry> for OutboxDto {
    fn from(entry: OutboxEntry) -> Self {
        OutboxDto {
            mutation_id: entry.mutation_id,
            entity_type: entry.entity_type,
            entity_id: entry.entity_id,
            operation: entry.operation,
            payload: entry.payload,
            attempts: entry.attempts,
        }
    }
}

#[derive(Serialize)]
struct HabitDto {
    id: String,
    title: String,
    schedule_type: String,
    weekdays: Option<Vec<i16>>,
    target_quantity: i64,
    unit: String,
    time_zone: String,
    paused_at: Option<String>,
    version: i64,
    updated_at: String,
    icon: String,
    goal_type: String,
    start_date: String,
    duration_days: Option<i64>,
    reminder_time: Option<String>,
    auto_log: bool,
}

impl From<StoredHabit> for HabitDto {
    fn from(habit: StoredHabit) -> Self {
        HabitDto {
            id: habit.id,
            title: habit.title,
            schedule_type: habit.schedule_type,
            weekdays: habit.weekdays,
            target_quantity: habit.target_quantity,
            unit: habit.unit,
            time_zone: habit.time_zone,
            paused_at: habit.paused_at,
            version: habit.version,
            updated_at: habit.updated_at,
            icon: habit.icon,
            goal_type: habit.goal_type,
            start_date: habit.start_date,
            duration_days: habit.duration_days,
            reminder_time: habit.reminder_time,
            auto_log: habit.auto_log,
        }
    }
}

#[derive(Serialize)]
struct HabitLogDto {
    id: String,
    habit_id: String,
    log_date: String,
    quantity: i64,
    status: String,
    version: i64,
    updated_at: String,
    note: String,
    mood: Option<i64>,
}

impl From<StoredHabitLog> for HabitLogDto {
    fn from(log: StoredHabitLog) -> Self {
        HabitLogDto {
            id: log.id,
            habit_id: log.habit_id,
            log_date: log.log_date,
            quantity: log.quantity,
            status: log.status,
            version: log.version,
            updated_at: log.updated_at,
            note: log.note,
            mood: log.mood,
        }
    }
}

#[derive(Debug, Serialize, Deserialize)]
struct NoteDto {
    id: String,
    title: String,
    content: String,
    task_id: Option<String>,
    version: i64,
    created_at: String,
    updated_at: String,
    folder_id: Option<String>,
    deleted_at: Option<String>,
}

impl From<StoredNote> for NoteDto {
    fn from(note: StoredNote) -> Self {
        NoteDto {
            id: note.id,
            title: note.title,
            content: note.content,
            task_id: note.task_id,
            version: note.version,
            created_at: note.created_at,
            updated_at: note.updated_at,
            folder_id: note.folder_id,
            deleted_at: note.deleted_at,
        }
    }
}

#[derive(Debug, Serialize, Deserialize)]
struct NoteFolderDto {
    id: String,
    name: String,
    parent_id: Option<String>,
    sort_order: i64,
    created_at: String,
    updated_at: String,
}

impl From<StoredNoteFolder> for NoteFolderDto {
    fn from(folder: StoredNoteFolder) -> Self {
        NoteFolderDto {
            id: folder.id,
            name: folder.name,
            parent_id: folder.parent_id,
            sort_order: folder.sort_order,
            created_at: folder.created_at,
            updated_at: folder.updated_at,
        }
    }
}

#[tauri::command]
fn notes_local(
    state: State<'_, AppState>,
    query: Option<String>,
    task_id: Option<String>,
) -> Result<Vec<NoteDto>, String> {
    let store = state.store.lock().map_err(|_| "store lock poisoned")?;
    let notes = store
        .notes_matching(query.as_deref().unwrap_or_default())
        .map_err(|error| error.to_string())?;
    Ok(notes
        .into_iter()
        .filter(|note| match &task_id {
            Some(task_id) if !task_id.is_empty() => note.task_id.as_deref() == Some(task_id),
            _ => true,
        })
        .map(NoteDto::from)
        .collect())
}

#[tauri::command]
fn note_local_create(
    state: State<'_, AppState>,
    title: String,
    content: String,
    task_id: Option<String>,
    folder_id: Option<String>,
) -> Result<NoteDto, String> {
    let id = uuid::Uuid::new_v4().to_string();
    let mutation_id = uuid::Uuid::new_v4().to_string();
    let note = NewNote {
        id: id.clone(),
        title,
        content,
        task_id,
        folder_id,
    };
    let mut store = state.store.lock().map_err(|_| "store lock poisoned")?;
    store
        .create_note(&note, &mutation_id, &now())
        .map_err(|error| error.to_string())?;
    store
        .notes()
        .map_err(|error| error.to_string())?
        .into_iter()
        .find(|stored| stored.id == id)
        .map(NoteDto::from)
        .ok_or_else(|| "NOTE_NOT_FOUND_AFTER_CREATE".to_string())
}

#[tauri::command]
fn note_local_update(
    state: State<'_, AppState>,
    note_id: String,
    title: Option<String>,
    content: Option<String>,
    expected_version: i64,
) -> Result<NoteDto, String> {
    let mutation_id = uuid::Uuid::new_v4().to_string();
    let patch = NotePatch { title, content };
    let mut store = state.store.lock().map_err(|_| "store lock poisoned")?;
    store
        .update_note(&note_id, &patch, expected_version, &mutation_id, &now())
        .map_err(|error| error.to_string())?;
    store
        .notes()
        .map_err(|error| error.to_string())?
        .into_iter()
        .find(|stored| stored.id == note_id)
        .map(NoteDto::from)
        .ok_or_else(|| "NOTE_NOT_FOUND_AFTER_UPDATE".to_string())
}

#[tauri::command]
fn note_local_delete(
    state: State<'_, AppState>,
    note_id: String,
    expected_version: i64,
) -> Result<(), String> {
    let mutation_id = uuid::Uuid::new_v4().to_string();
    let mut store = state.store.lock().map_err(|_| "store lock poisoned")?;
    store
        .delete_note(&note_id, expected_version, &mutation_id, &now())
        .map_err(|error| error.to_string())?;
    Ok(())
}

#[tauri::command]
fn notes_trash(state: State<'_, AppState>) -> Result<Vec<NoteDto>, String> {
    let store = state.store.lock().map_err(|_| "store lock poisoned")?;
    store
        .trashed_notes()
        .map(|notes| notes.into_iter().map(NoteDto::from).collect())
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn note_local_restore(
    state: State<'_, AppState>,
    note_id: String,
) -> Result<NoteDto, String> {
    let mutation_id = uuid::Uuid::new_v4().to_string();
    let mut store = state.store.lock().map_err(|_| "store lock poisoned")?;
    store
        .restore_note(&note_id, &mutation_id, &now())
        .map_err(|error| error.to_string())?;
    store
        .notes()
        .map_err(|error| error.to_string())?
        .into_iter()
        .find(|stored| stored.id == note_id)
        .map(NoteDto::from)
        .ok_or_else(|| "NOTE_NOT_FOUND_AFTER_RESTORE".to_string())
}

#[tauri::command]
fn note_local_purge(
    state: State<'_, AppState>,
    note_id: String,
    expected_version: i64,
) -> Result<(), String> {
    let mut store = state.store.lock().map_err(|_| "store lock poisoned")?;
    store
        .purge_note(&note_id, expected_version)
        .map_err(|error| error.to_string())?;
    Ok(())
}

#[tauri::command]
fn notes_trash_empty(state: State<'_, AppState>) -> Result<(), String> {
    let mut store = state.store.lock().map_err(|_| "store lock poisoned")?;
    store
        .purge_trashed_notes()
        .map_err(|error| error.to_string())?;
    Ok(())
}

#[tauri::command]
fn list_note_folders(state: State<'_, AppState>) -> Result<Vec<NoteFolderDto>, String> {
    let store = state.store.lock().map_err(|_| "store lock poisoned")?;
    store
        .note_folders()
        .map(|folders| folders.into_iter().map(NoteFolderDto::from).collect())
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn create_note_folder(
    state: State<'_, AppState>,
    id: String,
    name: String,
    parent_id: Option<String>,
) -> Result<NoteFolderDto, String> {
    let mut store = state.store.lock().map_err(|_| "store lock poisoned")?;
    store
        .create_note_folder(&id, &name, parent_id.as_deref(), &now())
        .map(NoteFolderDto::from)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn rename_note_folder(
    state: State<'_, AppState>,
    id: String,
    name: String,
) -> Result<NoteFolderDto, String> {
    let mut store = state.store.lock().map_err(|_| "store lock poisoned")?;
    store
        .rename_note_folder(&id, &name, &now())
        .map(NoteFolderDto::from)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn delete_note_folder(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let mut store = state.store.lock().map_err(|_| "store lock poisoned")?;
    store
        .delete_note_folder(&id)
        .map_err(|error| error.to_string())?;
    Ok(())
}

#[tauri::command]
fn move_note_to_folder(
    state: State<'_, AppState>,
    note_id: String,
    folder_id: Option<String>,
) -> Result<(), String> {
    let mut store = state.store.lock().map_err(|_| "store lock poisoned")?;
    store
        .set_note_folder(&note_id, folder_id.as_deref())
        .map_err(|error| error.to_string())?;
    Ok(())
}

#[tauri::command]
fn list_habits(state: State<'_, AppState>) -> Result<Vec<HabitDto>, String> {
    let store = state.store.lock().map_err(|_| "store lock poisoned")?;
    store
        .habits()
        .map(|habits| habits.into_iter().map(HabitDto::from).collect())
        .map_err(|error| error.to_string())
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
fn create_habit(
    state: State<'_, AppState>,
    id: String,
    title: String,
    schedule_type: String,
    weekdays: Option<Vec<i16>>,
    target_quantity: i64,
    unit: String,
    time_zone: String,
    icon: Option<String>,
    goal_type: Option<String>,
    start_date: Option<String>,
    duration_days: Option<i64>,
    reminder_time: Option<String>,
    auto_log: Option<bool>,
) -> Result<HabitDto, String> {
    let mut store = state.store.lock().map_err(|_| "store lock poisoned")?;
    let habit = NewHabit {
        id: id.clone(),
        title,
        schedule_type,
        weekdays,
        target_quantity,
        unit,
        time_zone,
        icon: icon.unwrap_or_else(planna_desktop_core::default_habit_icon),
        goal_type: goal_type.unwrap_or_else(planna_desktop_core::default_goal_type),
        start_date: start_date.unwrap_or_default(),
        duration_days,
        reminder_time,
        auto_log: auto_log.unwrap_or(true),
    };
    let mutation_id = uuid::Uuid::new_v4().to_string();
    store
        .create_habit(&habit, &mutation_id, &now())
        .map_err(|error| error.to_string())?;
    let created = store
        .habits()
        .map_err(|error| error.to_string())?
        .into_iter()
        .find(|stored| stored.id == id)
        .map(HabitDto::from)
        .ok_or_else(|| "HABIT_NOT_FOUND_AFTER_CREATE".to_string())?;
    drop(store);
    state.reminders.wake();
    Ok(created)
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
fn update_habit(
    state: State<'_, AppState>,
    habit_id: String,
    title: Option<String>,
    schedule_type: Option<String>,
    weekdays: Option<Vec<i16>>,
    target_quantity: Option<i64>,
    unit: Option<String>,
    paused: Option<bool>,
    icon: Option<String>,
    goal_type: Option<String>,
    start_date: Option<String>,
    duration_days: Option<i64>,
    clear_duration: Option<bool>,
    reminder_time: Option<String>,
    clear_reminder: Option<bool>,
    auto_log: Option<bool>,
) -> Result<HabitDto, String> {
    let mut store = state.store.lock().map_err(|_| "store lock poisoned")?;
    let patch = HabitPatchLocal {
        title,
        schedule_type,
        weekdays,
        target_quantity,
        unit,
        paused,
        icon,
        goal_type,
        start_date,
        duration_days,
        clear_duration: clear_duration.unwrap_or(false),
        reminder_time,
        clear_reminder: clear_reminder.unwrap_or(false),
        auto_log,
    };
    let mutation_id = uuid::Uuid::new_v4().to_string();
    store
        .update_habit(&habit_id, &patch, &mutation_id, &now())
        .map_err(|error| error.to_string())?;
    let updated = store
        .habits()
        .map_err(|error| error.to_string())?
        .into_iter()
        .find(|habit| habit.id == habit_id)
        .map(HabitDto::from)
        .ok_or_else(|| "HABIT_NOT_FOUND_AFTER_UPDATE".to_string())?;
    drop(store);
    state.reminders.wake();
    Ok(updated)
}

#[tauri::command]
fn update_habit_log_journal(
    state: State<'_, AppState>,
    habit_id: String,
    log_date: String,
    note: String,
    mood: Option<i64>,
) -> Result<HabitLogDto, String> {
    let mut store = state.store.lock().map_err(|_| "store lock poisoned")?;
    store
        .update_habit_log_journal(&habit_id, &log_date, &note, mood)
        .map(HabitLogDto::from)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn delete_habit(
    state: State<'_, AppState>,
    habit_id: String,
    expected_version: i64,
) -> Result<(), String> {
    let mut store = state.store.lock().map_err(|_| "store lock poisoned")?;
    let mutation_id = uuid::Uuid::new_v4().to_string();
    store
        .delete_habit(&habit_id, expected_version, &mutation_id, &now())
        .map_err(|error| error.to_string())?;
    drop(store);
    state.reminders.wake();
    Ok(())
}

#[tauri::command]
fn upsert_habit_log(
    state: State<'_, AppState>,
    habit_id: String,
    log_date: String,
    quantity: i64,
    status: String,
) -> Result<HabitLogDto, String> {
    let mut store = state.store.lock().map_err(|_| "store lock poisoned")?;
    let mutation_id = uuid::Uuid::new_v4().to_string();
    store
        .upsert_habit_log(
            &habit_id,
            &log_date,
            quantity,
            &status,
            &mutation_id,
            &now(),
        )
        .map_err(|error| error.to_string())?;
    let log = store
        .habit_logs(&habit_id, &log_date, &log_date)
        .map_err(|error| error.to_string())?
        .into_iter()
        .next()
        .map(HabitLogDto::from)
        .ok_or_else(|| "HABIT_LOG_NOT_FOUND_AFTER_UPSERT".to_string())?;
    drop(store);
    state.reminders.wake();
    Ok(log)
}

#[tauri::command]
fn list_habit_logs(
    state: State<'_, AppState>,
    habit_id: String,
    from: String,
    to: String,
) -> Result<Vec<HabitLogDto>, String> {
    let store = state.store.lock().map_err(|_| "store lock poisoned")?;
    store
        .habit_logs(&habit_id, &from, &to)
        .map(|logs| logs.into_iter().map(HabitLogDto::from).collect())
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn list_tasks(state: State<'_, AppState>, list_id: String) -> Result<Vec<TaskDto>, String> {
    let store = state.store.lock().map_err(|_| "store lock poisoned")?;
    store
        .tasks_for_list(&list_id)
        .map(|tasks| tasks.into_iter().map(TaskDto::from).collect())
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn list_all_tasks(state: State<'_, AppState>) -> Result<Vec<TaskDto>, String> {
    let store = state.store.lock().map_err(|_| "store lock poisoned")?;
    store
        .tasks_all()
        .map(|tasks| tasks.into_iter().map(TaskDto::from).collect())
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn list_task_lists(state: State<'_, AppState>) -> Result<Vec<TaskListDto>, String> {
    let store = state.store.lock().map_err(|_| "store lock poisoned")?;
    store
        .task_lists()
        .map(|lists| lists.into_iter().map(TaskListDto::from).collect())
        .map_err(|error| error.to_string())
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
fn create_project_list(
    state: State<'_, AppState>,
    id: String,
    name: String,
    description: Option<String>,
    color: Option<String>,
    icon: Option<String>,
    parent_id: Option<String>,
    layout: Option<String>,
    sort_order: Option<f64>,
) -> Result<TaskListDto, String> {
    let mut store = state.store.lock().map_err(|_| "store lock poisoned")?;
    let list = NewProjectList {
        id: id.clone(),
        name,
        description: description.unwrap_or_default(),
        color,
        icon,
        parent_id,
        layout: layout.unwrap_or_else(|| "list".to_string()),
        sort_order: sort_order.unwrap_or(0.0),
    };
    let mutation_id = uuid::Uuid::new_v4().to_string();
    let created = store
        .create_project_list(&list, &mutation_id, &now())
        .map_err(|error| error.to_string())?;
    if !created {
        return Err("DUPLICATE_MUTATION".to_string());
    }
    store
        .task_lists()
        .map_err(|error| error.to_string())?
        .into_iter()
        .find(|stored| stored.id == id)
        .map(TaskListDto::from)
        .ok_or_else(|| "LIST_NOT_FOUND_AFTER_CREATE".to_string())
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
fn update_project_list(
    state: State<'_, AppState>,
    id: String,
    name: String,
    description: Option<String>,
    color: Option<String>,
    icon: Option<String>,
    parent_id: Option<String>,
    layout: Option<String>,
    sort_order: Option<f64>,
    expected_version: i64,
) -> Result<TaskListDto, String> {
    let mut store = state.store.lock().map_err(|_| "store lock poisoned")?;
    let list = NewProjectList {
        id: id.clone(),
        name,
        description: description.unwrap_or_default(),
        color,
        icon,
        parent_id,
        layout: layout.unwrap_or_else(|| "list".to_string()),
        sort_order: sort_order.unwrap_or(0.0),
    };
    let mutation_id = uuid::Uuid::new_v4().to_string();
    store
        .update_project_list(&list, expected_version, &mutation_id, &now())
        .map_err(|error| match error {
            planna_desktop_core::StoreError::Conflict { .. } => "VERSION_CONFLICT".to_string(),
            other => other.to_string(),
        })?;
    store
        .task_lists()
        .map_err(|error| error.to_string())?
        .into_iter()
        .find(|stored| stored.id == id)
        .map(TaskListDto::from)
        .ok_or_else(|| "LIST_NOT_FOUND_AFTER_UPDATE".to_string())
}

#[tauri::command]
fn delete_project_list(
    state: State<'_, AppState>,
    id: String,
    expected_version: i64,
) -> Result<(), String> {
    let mut store = state.store.lock().map_err(|_| "store lock poisoned")?;
    let mutation_id = uuid::Uuid::new_v4().to_string();
    store
        .delete_project_list(&id, expected_version, &mutation_id, &now())
        .map_err(|error| match error {
            planna_desktop_core::StoreError::Conflict { .. } => "VERSION_CONFLICT".to_string(),
            other => other.to_string(),
        })?;
    Ok(())
}

#[tauri::command]
fn update_task_status(
    state: State<'_, AppState>,
    id: String,
    expected_version: i64,
    status: String,
) -> Result<TaskDto, String> {
    let mut store = state.store.lock().map_err(|_| "store lock poisoned")?;
    let patch = TaskPatch {
        status: Some(status),
        ..Default::default()
    };
    let mutation_id = uuid::Uuid::new_v4().to_string();
    store
        .update_task(&id, &patch, expected_version, &mutation_id, &now())
        .map_err(|error| match error {
            planna_desktop_core::StoreError::Conflict { .. } => "VERSION_CONFLICT".to_string(),
            other => other.to_string(),
        })?;
    let updated = store
        .task_by_id(&id)
        .map_err(|error| error.to_string())?
        .map(TaskDto::from)
        .ok_or_else(|| "TASK_NOT_FOUND_AFTER_UPDATE".to_string())?;
    drop(store);
    state.reminders.wake();
    Ok(updated)
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
fn update_task(
    state: State<'_, AppState>,
    id: String,
    expected_version: i64,
    title: Option<String>,
    description: Option<String>,
    status: Option<String>,
    priority: Option<i64>,
    list_id: Option<String>,
    all_day: Option<bool>,
    due_local_date: Option<String>,
    clear_due_date: Option<bool>,
    start_at: Option<String>,
    due_at: Option<String>,
    clear_times: Option<bool>,
    reminder_at: Option<String>,
    clear_reminder: Option<bool>,
) -> Result<TaskDto, String> {
    let mut store = state.store.lock().map_err(|_| "store lock poisoned")?;
    let patch = TaskPatch {
        title,
        description,
        status,
        priority,
        list_id,
        all_day,
        due_local_date: if clear_due_date.unwrap_or(false) {
            Some(None)
        } else {
            due_local_date.map(Some)
        },
        start_at: if clear_times.unwrap_or(false) {
            Some(None)
        } else {
            start_at.map(Some)
        },
        due_at: if clear_times.unwrap_or(false) {
            Some(None)
        } else {
            due_at.map(Some)
        },
        reminder_at: if clear_reminder.unwrap_or(false) {
            Some(None)
        } else {
            reminder_at.map(Some)
        },
    };
    if patch.title.is_none()
        && patch.description.is_none()
        && patch.status.is_none()
        && patch.priority.is_none()
        && patch.list_id.is_none()
        && patch.all_day.is_none()
        && patch.due_local_date.is_none()
        && patch.start_at.is_none()
        && patch.due_at.is_none()
        && patch.reminder_at.is_none()
    {
        return store
            .task_by_id(&id)
            .map_err(|error| error.to_string())?
            .map(TaskDto::from)
            .ok_or_else(|| "TASK_NOT_FOUND".to_string());
    }
    let mutation_id = uuid::Uuid::new_v4().to_string();
    store
        .update_task(&id, &patch, expected_version, &mutation_id, &now())
        .map_err(|error| match error {
            planna_desktop_core::StoreError::Conflict { .. } => "VERSION_CONFLICT".to_string(),
            planna_desktop_core::StoreError::Validation(message) if message.contains("title") => {
                "INVALID_TITLE".to_string()
            }
            planna_desktop_core::StoreError::Validation(message)
                if message.contains("priority") =>
            {
                "INVALID_PRIORITY".to_string()
            }
            other => other.to_string(),
        })?;
    let updated = store
        .task_by_id(&id)
        .map_err(|error| error.to_string())?
        .map(TaskDto::from)
        .ok_or_else(|| "TASK_NOT_FOUND_AFTER_UPDATE".to_string())?;
    drop(store);
    state.reminders.wake();
    Ok(updated)
}

#[tauri::command]
fn delete_task(
    state: State<'_, AppState>,
    id: String,
    expected_version: i64,
) -> Result<(), String> {
    let mut store = state.store.lock().map_err(|_| "store lock poisoned")?;
    let mutation_id = uuid::Uuid::new_v4().to_string();
    store
        .delete_task(&id, expected_version, &mutation_id, &now())
        .map_err(|error| match error {
            planna_desktop_core::StoreError::Conflict { .. } => "VERSION_CONFLICT".to_string(),
            other => other.to_string(),
        })?;
    drop(store);
    state.reminders.wake();
    Ok(())
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
fn create_task(
    state: State<'_, AppState>,
    id: String,
    list_id: String,
    title: String,
    priority: Option<i64>,
    all_day: Option<bool>,
    due_local_date: Option<String>,
    start_at: Option<String>,
    due_at: Option<String>,
    reminder_at: Option<String>,
) -> Result<TaskDto, String> {
    let mut store = state.store.lock().map_err(|_| "store lock poisoned")?;
    let task = NewTask {
        id: id.clone(),
        list_id: list_id.clone(),
        title,
        time_zone: "Asia/Shanghai".to_string(),
        all_day: all_day.unwrap_or(false),
        due_at,
        due_local_date,
        start_at,
        priority: priority.unwrap_or(0),
        reminder_at,
    };
    let mutation_id = uuid::Uuid::new_v4().to_string();
    let created = store
        .create_task(&task, &mutation_id, &now())
        .map_err(|error| error.to_string())?;
    if !created {
        return Err("DUPLICATE_MUTATION".to_string());
    }
    let created = store
        .tasks_for_list(&list_id)
        .map_err(|error| error.to_string())?
        .into_iter()
        .find(|stored| stored.id == id)
        .map(TaskDto::from)
        .ok_or_else(|| "TASK_NOT_FOUND_AFTER_CREATE".to_string())?;
    drop(store);
    state.reminders.wake();
    Ok(created)
}

#[tauri::command]
fn list_steps(state: State<'_, AppState>, task_id: String) -> Result<Vec<StepDto>, String> {
    let store = state.store.lock().map_err(|_| "store lock poisoned")?;
    store
        .steps_for_task(&task_id)
        .map(|steps| steps.into_iter().map(StepDto::from).collect())
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn create_step(
    state: State<'_, AppState>,
    id: String,
    task_id: String,
    title: String,
    position: Option<f64>,
    estimate_minutes: Option<i64>,
    reminder_at: Option<String>,
) -> Result<StepDto, String> {
    let mut store = state.store.lock().map_err(|_| "store lock poisoned")?;
    let step = NewStep {
        id: id.clone(),
        task_id: task_id.clone(),
        title,
        position: position.unwrap_or(0.0),
        estimate_minutes,
        reminder_at,
    };
    let mutation_id = uuid::Uuid::new_v4().to_string();
    store
        .create_step(&step, &mutation_id, &now())
        .map_err(|error| error.to_string())?;
    let created = store
        .step_by_id(&id)
        .map_err(|error| error.to_string())?
        .map(StepDto::from)
        .ok_or_else(|| "STEP_NOT_FOUND_AFTER_CREATE".to_string())?;
    drop(store);
    state.reminders.wake();
    Ok(created)
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
fn update_step(
    state: State<'_, AppState>,
    id: String,
    expected_version: i64,
    title: Option<String>,
    is_done: Option<bool>,
    position: Option<f64>,
    estimate_minutes: Option<i64>,
    clear_estimate: Option<bool>,
    reminder_at: Option<String>,
    clear_reminder: Option<bool>,
) -> Result<StepDto, String> {
    let mut store = state.store.lock().map_err(|_| "store lock poisoned")?;
    let patch = StepPatchLocal {
        title,
        is_done,
        position,
        estimate_minutes: if clear_estimate.unwrap_or(false) {
            Some(None)
        } else {
            estimate_minutes.map(Some)
        },
        reminder_at: if clear_reminder.unwrap_or(false) {
            Some(None)
        } else {
            reminder_at.map(Some)
        },
    };
    if patch.title.is_none()
        && patch.is_done.is_none()
        && patch.position.is_none()
        && patch.estimate_minutes.is_none()
        && patch.reminder_at.is_none()
    {
        return store
            .step_by_id(&id)
            .map_err(|error| error.to_string())?
            .map(StepDto::from)
            .ok_or_else(|| "STEP_NOT_FOUND".to_string());
    }
    let mutation_id = uuid::Uuid::new_v4().to_string();
    store
        .update_step(&id, &patch, expected_version, &mutation_id, &now())
        .map_err(|error| match error {
            planna_desktop_core::StoreError::Conflict { .. } => "VERSION_CONFLICT".to_string(),
            other => other.to_string(),
        })?;
    let updated = store
        .step_by_id(&id)
        .map_err(|error| error.to_string())?
        .map(StepDto::from)
        .ok_or_else(|| "STEP_NOT_FOUND_AFTER_UPDATE".to_string())?;
    drop(store);
    state.reminders.wake();
    Ok(updated)
}

#[tauri::command]
fn delete_step(
    state: State<'_, AppState>,
    id: String,
    expected_version: i64,
) -> Result<(), String> {
    let mut store = state.store.lock().map_err(|_| "store lock poisoned")?;
    let mutation_id = uuid::Uuid::new_v4().to_string();
    store
        .delete_step(&id, expected_version, &mutation_id, &now())
        .map_err(|error| match error {
            planna_desktop_core::StoreError::Conflict { .. } => "VERSION_CONFLICT".to_string(),
            other => other.to_string(),
        })?;
    drop(store);
    state.reminders.wake();
    Ok(())
}

#[tauri::command]
fn list_tags(state: State<'_, AppState>) -> Result<Vec<TagDto>, String> {
    let store = state.store.lock().map_err(|_| "store lock poisoned")?;
    store
        .tags()
        .map(|tags| tags.into_iter().map(TagDto::from).collect())
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn create_tag(
    state: State<'_, AppState>,
    id: String,
    name: String,
    description: String,
    color: String,
) -> Result<TagDto, String> {
    let mut store = state.store.lock().map_err(|_| "store lock poisoned")?;
    let tag = NewTag {
        id: id.clone(),
        name,
        description,
        color,
    };
    store
        .create_tag(&tag, &now())
        .map_err(|error| error.to_string())?;
    store
        .tag_by_id(&id)
        .map_err(|error| error.to_string())?
        .map(TagDto::from)
        .ok_or_else(|| "TAG_NOT_FOUND_AFTER_CREATE".to_string())
}

#[tauri::command]
fn list_task_tags(state: State<'_, AppState>) -> Result<Vec<TaskTag>, String> {
    let store = state.store.lock().map_err(|_| "store lock poisoned")?;
    store.all_task_tags().map_err(|error| error.to_string())
}

#[tauri::command]
fn set_task_tags(
    state: State<'_, AppState>,
    task_id: String,
    tag_ids: Vec<String>,
) -> Result<(), String> {
    let mut store = state.store.lock().map_err(|_| "store lock poisoned")?;
    store
        .set_task_tags(&task_id, &tag_ids)
        .map_err(|error| error.to_string())?;
    Ok(())
}

#[tauri::command]
fn pending_mutations(state: State<'_, AppState>, limit: i64) -> Result<Vec<OutboxDto>, String> {
    let store = state.store.lock().map_err(|_| "store lock poisoned")?;
    store
        .pending_mutations(limit)
        .map(|entries| entries.into_iter().map(OutboxDto::from).collect())
        .map_err(|error| error.to_string())
}

fn now() -> String {
    use std::time::{SystemTime, UNIX_EPOCH};
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis())
        .unwrap_or(0);
    format!("{millis}")
}

struct HttpTransport {
    base_url: String,
    session: Arc<SessionManager>,
}

impl HttpTransport {
    fn new(base_url: String, session: Arc<SessionManager>) -> Self {
        Self {
            base_url: base_url.trim_end_matches('/').to_string(),
            session,
        }
    }

    fn classify(status: reqwest::StatusCode) -> TransportError {
        if status == reqwest::StatusCode::GONE {
            return TransportError::CursorExpired;
        }
        if status == reqwest::StatusCode::TOO_MANY_REQUESTS || status.is_server_error() {
            return TransportError::Retryable(format!("HTTP {}", status.as_u16()));
        }
        TransportError::Fatal(format!("HTTP {}", status.as_u16()))
    }

    fn classify_session_error(error: String) -> TransportError {
        if error == "OFFLINE" || error.starts_with("NETWORK_ERROR") || error == "KEYRING_UNAVAILABLE" {
            TransportError::Retryable(error)
        } else {
            TransportError::Fatal(error)
        }
    }
}

impl SyncTransport for HttpTransport {
    fn push(&mut self, request: &PushRequest) -> Result<PushResponse, TransportError> {
        let base_url = self.base_url.clone();
        let response = self
            .session
            .send_with_auth(&base_url, |client, token| {
                client
                    .post(format!("{base_url}/sync/push"))
                    .bearer_auth(token)
                    .json(request)
            })
            .map_err(Self::classify_session_error)?;
        if !response.status().is_success() {
            return Err(Self::classify(response.status()));
        }
        response
            .json::<PushResponse>()
            .map_err(|error| TransportError::Fatal(error.to_string()))
    }

    fn pull(&mut self, cursor: Option<&str>, limit: i64) -> Result<PullResponse, TransportError> {
        let base_url = self.base_url.clone();
        let response = self
            .session
            .send_with_auth(&base_url, |client, token| {
                let mut request = client
                    .get(format!("{base_url}/sync/pull"))
                    .bearer_auth(token)
                    .query(&[("limit", limit.to_string())]);
                if let Some(cursor) = cursor {
                    request = request.query(&[("cursor", cursor.to_string())]);
                }
                request
            })
            .map_err(Self::classify_session_error)?;
        if !response.status().is_success() {
            return Err(Self::classify(response.status()));
        }
        response
            .json::<PullResponse>()
            .map_err(|error| TransportError::Fatal(error.to_string()))
    }
}

#[derive(Serialize)]
struct OutboxStatusDto {
    pending: i64,
    failed: i64,
}

#[derive(Serialize)]
struct OutboxIssueDto {
    mutation_id: String,
    entity_type: String,
    entity_id: String,
    operation: String,
    attempts: i64,
    last_error: Option<String>,
}

#[derive(Serialize)]
struct ConflictDto {
    mutation_id: String,
    entity_type: String,
    entity_id: String,
    server_version: i64,
    created_at: String,
}

#[tauri::command]
fn list_conflicts(state: State<'_, AppState>) -> Result<Vec<ConflictDto>, String> {
    let store = state.store.lock().map_err(|_| "store lock poisoned")?;
    store
        .conflicts()
        .map(|conflicts| {
            conflicts
                .into_iter()
                .map(|entry| ConflictDto {
                    mutation_id: entry.mutation_id,
                    entity_type: entry.entity_type,
                    entity_id: entry.entity_id,
                    server_version: entry.server_version,
                    created_at: entry.created_at,
                })
                .collect()
        })
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn export_conflicts(state: State<'_, AppState>) -> Result<String, String> {
    let store = state.store.lock().map_err(|_| "store lock poisoned")?;
    let conflicts = store.conflicts().map_err(|error| error.to_string())?;
    let rows: Vec<serde_json::Value> = conflicts
        .into_iter()
        .map(|entry| {
            serde_json::json!({
                "mutation_id": entry.mutation_id,
                "entity_type": entry.entity_type,
                "entity_id": entry.entity_id,
                "server_version": entry.server_version,
                "server_entity": serde_json::from_str::<serde_json::Value>(&entry.server_entity)
                    .unwrap_or(serde_json::Value::Null),
                "created_at": entry.created_at
            })
        })
        .collect();
    serde_json::to_string_pretty(&serde_json::json!({
        "schema_version": "conflict-ledger-v1",
        "exported_at": now(),
        "conflicts": rows
    }))
    .map_err(|error| error.to_string())
}

#[tauri::command]
fn resolve_conflict(
    state: State<'_, AppState>,
    mutation_id: String,
    strategy: String,
) -> Result<bool, String> {
    let result = {
        let mut store = state.store.lock().map_err(|_| "store lock poisoned")?;
        match strategy.as_str() {
            "server" => store
                .resolve_conflict_keep_server(&mutation_id)
                .map_err(|error| error.to_string()),
            "retry" => store
                .resolve_conflict_retry(&mutation_id)
                .map_err(|error| error.to_string()),
            "overwrite" => store
                .resolve_conflict_overwrite(&mutation_id)
                .map_err(|error| error.to_string()),
            _ => Err("UNKNOWN_STRATEGY".to_string()),
        }
    };
    if result.is_ok() {
        state.reminders.wake();
    }
    result
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct FocusSessionDto {
    id: String,
    task_id: Option<String>,
    started_at: String,
    ended_at: Option<String>,
    planned_seconds: i64,
    actual_seconds: i64,
    break_seconds: i64,
    state: String,
    version: i64,
    created_at: String,
    updated_at: String,
}

#[derive(Deserialize)]
struct FocusListResponse {
    items: Vec<FocusSessionDto>,
}

fn focus_error(response: reqwest::blocking::Response) -> String {
    let status = response.status().as_u16();
    let code = response
        .json::<serde_json::Value>()
        .ok()
        .and_then(|body| {
            body.get("error")
                .and_then(|error| error.get("code"))
                .and_then(|code| code.as_str())
                .map(str::to_string)
        })
        .unwrap_or_else(|| "HTTP_ERROR".to_string());
    format!("{status}:{code}")
}

#[tauri::command]
fn focus_list(
    state: State<'_, AppState>,
    base_url: String,
    
    limit: Option<i64>,
    task_id: Option<String>,
) -> Result<Vec<FocusSessionDto>, String> {
    let mut url = format!(
        "{}/focus-sessions?limit={}",
        base(&base_url),
        limit.unwrap_or(20)
    );
    if let Some(task_id) = task_id.filter(|value| !value.is_empty()) {
        url.push_str("&task_id=");
        url.push_str(&urlencoding::encode(&task_id));
    }
    let response = state.session.send_with_auth(&base_url, |client, token| {
        client
        .get(url.as_str())
        .bearer_auth(token)
        
    })?;
    if !response.status().is_success() {
        return Err(focus_error(response));
    }
    let page: FocusListResponse = response.json().map_err(|error| error.to_string())?;
    Ok(page.items)
}

#[tauri::command]
fn focus_start(
    state: State<'_, AppState>,
    base_url: String,
    
    task_id: Option<String>,
    planned_seconds: i64,
) -> Result<FocusSessionDto, String> {
    let response = state.session.send_with_auth(&base_url, |client, token| {
        client
        .post(format!("{}/focus-sessions", base(&base_url)))
        .bearer_auth(token)
        .header("Idempotency-Key", uuid::Uuid::new_v4().to_string())
        .json(&serde_json::json!({
            "task_id": task_id,
            "planned_seconds": planned_seconds
        }))
        
    })?;
    if !response.status().is_success() {
        return Err(focus_error(response));
    }
    response.json().map_err(|error| error.to_string())
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
fn focus_update(
    app_state: State<'_, AppState>,
    base_url: String,
    session_id: String,
    expected_version: i64,
    state: String,
    actual_seconds: i64,
    break_seconds: i64,
    ended_at: Option<String>,
) -> Result<FocusSessionDto, String> {
    let mut body = serde_json::json!({
        "state": state,
        "actual_seconds": actual_seconds,
        "break_seconds": break_seconds
    });
    if let Some(ended_at) = ended_at {
        body["ended_at"] = serde_json::Value::String(ended_at);
    }
    let response = app_state.session.send_with_auth(&base_url, |client, token| {
        client
        .patch(format!("{}/focus-sessions/{session_id}", base(&base_url)))
        .bearer_auth(token)
        .header("Idempotency-Key", uuid::Uuid::new_v4().to_string())
        .header("If-Match", format!("\"v{expected_version}\""))
        .json(&body)
        
    })?;
    if !response.status().is_success() {
        return Err(focus_error(response));
    }
    response.json().map_err(|error| error.to_string())
}

#[derive(Debug, Serialize, Deserialize)]
struct GoalProgressDto {
    completed_milestones: i64,
    total_milestones: i64,
    percent: i64,
}

#[derive(Debug, Serialize, Deserialize)]
struct MilestoneDto {
    id: String,
    goal_id: String,
    title: String,
    due_date: Option<String>,
    completed: bool,
    position: i64,
    version: i64,
    created_at: String,
    updated_at: String,
}

#[derive(Debug, Serialize, Deserialize)]
struct GoalDto {
    id: String,
    title: String,
    description: String,
    target_date: Option<String>,
    status: String,
    version: i64,
    created_at: String,
    updated_at: String,
    progress: GoalProgressDto,
    milestones: Vec<MilestoneDto>,
}

#[derive(Deserialize)]
struct GoalListResponse {
    items: Vec<GoalDto>,
}

#[tauri::command]
fn goal_list(
    state: State<'_, AppState>,base_url: String, ) -> Result<Vec<GoalDto>, String> {
    let response = state.session.send_with_auth(&base_url, |client, token| {
        client
        .get(format!("{}/goals", base(&base_url)))
        .bearer_auth(token)
        
    })?;
    if !response.status().is_success() {
        return Err(focus_error(response));
    }
    let page: GoalListResponse = response.json().map_err(|error| error.to_string())?;
    Ok(page.items)
}

#[tauri::command]
fn goal_create(
    state: State<'_, AppState>,
    base_url: String,
    
    title: String,
    description: String,
    target_date: Option<String>,
) -> Result<GoalDto, String> {
    let response = state.session.send_with_auth(&base_url, |client, token| {
        client
        .post(format!("{}/goals", base(&base_url)))
        .bearer_auth(token)
        .header("Idempotency-Key", uuid::Uuid::new_v4().to_string())
        .json(&serde_json::json!({
            "title": title,
            "description": description,
            "target_date": target_date
        }))
        
    })?;
    if !response.status().is_success() {
        return Err(focus_error(response));
    }
    response.json().map_err(|error| error.to_string())
}

#[tauri::command]
fn goal_update(
    state: State<'_, AppState>,
    base_url: String,
    
    goal_id: String,
    expected_version: i64,
    patch: serde_json::Value,
) -> Result<GoalDto, String> {
    let response = state.session.send_with_auth(&base_url, |client, token| {
        client
        .patch(format!("{}/goals/{goal_id}", base(&base_url)))
        .bearer_auth(token)
        .header("Idempotency-Key", uuid::Uuid::new_v4().to_string())
        .json(&serde_json::json!({
            "expected_version": expected_version,
            "patch": patch
        }))
        
    })?;
    if !response.status().is_success() {
        return Err(focus_error(response));
    }
    response.json().map_err(|error| error.to_string())
}

#[tauri::command]
fn goal_add_milestone(
    state: State<'_, AppState>,
    base_url: String,
    
    goal_id: String,
    title: String,
    due_date: Option<String>,
) -> Result<MilestoneDto, String> {
    let response = state.session.send_with_auth(&base_url, |client, token| {
        client
        .post(format!("{}/goals/{goal_id}/milestones", base(&base_url)))
        .bearer_auth(token)
        .header("Idempotency-Key", uuid::Uuid::new_v4().to_string())
        .json(&serde_json::json!({
            "title": title,
            "due_date": due_date
        }))
        
    })?;
    if !response.status().is_success() {
        return Err(focus_error(response));
    }
    response.json().map_err(|error| error.to_string())
}

#[tauri::command]
fn goal_update_milestone(
    state: State<'_, AppState>,
    base_url: String,
    
    goal_id: String,
    milestone_id: String,
    expected_version: i64,
    patch: serde_json::Value,
) -> Result<MilestoneDto, String> {
    let response = state.session.send_with_auth(&base_url, |client, token| {
        client
        .patch(format!(
            "{}/goals/{goal_id}/milestones/{milestone_id}",
            base(&base_url)
        ))
        .bearer_auth(token)
        .header("Idempotency-Key", uuid::Uuid::new_v4().to_string())
        .json(&serde_json::json!({
            "expected_version": expected_version,
            "patch": patch
        }))
        
    })?;
    if !response.status().is_success() {
        return Err(focus_error(response));
    }
    response.json().map_err(|error| error.to_string())
}

#[derive(Debug, Serialize, Deserialize)]
struct FocusDayStatDto {
    date: String,
    completed_sessions: i64,
    actual_seconds: i64,
}

#[derive(Debug, Serialize, Deserialize)]
struct FocusStatsDto {
    from: String,
    to: String,
    time_zone: String,
    total_sessions: i64,
    completed_sessions: i64,
    abandoned_sessions: i64,
    actual_seconds: i64,
    days: Vec<FocusDayStatDto>,
}

#[tauri::command]
fn focus_stats(
    state: State<'_, AppState>,
    base_url: String,
    
    from: String,
    to: String,
    time_zone: String,
) -> Result<FocusStatsDto, String> {
    let response = state.session.send_with_auth(&base_url, |client, token| {
        client
        .get(format!(
            "{}/focus-sessions/stats?from={from}&to={to}&time_zone={}",
            base(&base_url),
            urlencoding::encode(&time_zone)
        ))
        .bearer_auth(token)
        
    })?;
    if !response.status().is_success() {
        return Err(focus_error(response));
    }
    response.json().map_err(|error| error.to_string())
}

#[derive(Deserialize)]
struct NoteListResponse {
    items: Vec<NoteDto>,
}

#[tauri::command]
fn note_list(
    state: State<'_, AppState>,
    base_url: String,
    
    query: Option<String>,
    task_id: Option<String>,
    limit: Option<i64>,
) -> Result<Vec<NoteDto>, String> {
    let mut url = format!("{}/notes?limit={}", base(&base_url), limit.unwrap_or(50));
    if let Some(query) = query.filter(|value| !value.trim().is_empty()) {
        url.push_str("&query=");
        url.push_str(&urlencoding::encode(&query));
    }
    if let Some(task_id) = task_id.filter(|value| !value.is_empty()) {
        url.push_str("&task_id=");
        url.push_str(&urlencoding::encode(&task_id));
    }
    let response = state.session.send_with_auth(&base_url, |client, token| {
        client
        .get(url.as_str())
        .bearer_auth(token)
        
    })?;
    if !response.status().is_success() {
        return Err(focus_error(response));
    }
    let page: NoteListResponse = response.json().map_err(|error| error.to_string())?;
    Ok(page.items)
}

#[tauri::command]
fn note_create(
    state: State<'_, AppState>,
    base_url: String,
    
    title: String,
    content: String,
    task_id: Option<String>,
) -> Result<NoteDto, String> {
    let response = state.session.send_with_auth(&base_url, |client, token| {
        client
        .post(format!("{}/notes", base(&base_url)))
        .bearer_auth(token)
        .header("Idempotency-Key", uuid::Uuid::new_v4().to_string())
        .json(&serde_json::json!({
            "title": title,
            "content": content,
            "task_id": task_id
        }))
        
    })?;
    if !response.status().is_success() {
        return Err(focus_error(response));
    }
    response.json().map_err(|error| error.to_string())
}

#[tauri::command]
fn note_update(
    state: State<'_, AppState>,
    base_url: String,
    
    note_id: String,
    expected_version: i64,
    title: Option<String>,
    content: Option<String>,
) -> Result<NoteDto, String> {
    let mut patch = serde_json::Map::new();
    if let Some(title) = title {
        patch.insert("title".to_string(), serde_json::Value::String(title));
    }
    if let Some(content) = content {
        patch.insert("content".to_string(), serde_json::Value::String(content));
    }
    let response = state.session.send_with_auth(&base_url, |client, token| {
        client
        .patch(format!("{}/notes/{note_id}", base(&base_url)))
        .bearer_auth(token)
        .header("Idempotency-Key", uuid::Uuid::new_v4().to_string())
        .json(&serde_json::json!({
            "expected_version": expected_version,
            "patch": serde_json::Value::Object(patch.clone())
        }))
        
    })?;
    if !response.status().is_success() {
        return Err(focus_error(response));
    }
    response.json().map_err(|error| error.to_string())
}

#[tauri::command]
fn note_delete(
    state: State<'_, AppState>,
    base_url: String,
    
    note_id: String,
    expected_version: i64,
) -> Result<(), String> {
    let response = state.session.send_with_auth(&base_url, |client, token| {
        client
        .delete(format!("{}/notes/{note_id}", base(&base_url)))
        .bearer_auth(token)
        .header("Idempotency-Key", uuid::Uuid::new_v4().to_string())
        .header("If-Match", format!("\"v{expected_version}\""))
        
    })?;
    if !response.status().is_success() {
        return Err(focus_error(response));
    }
    Ok(())
}

#[derive(Debug, Serialize, Deserialize)]
struct GoalBreakdownSuggestionDto {
    title: String,
    estimate_minutes: Option<i64>,
    position: i64,
}

#[derive(Deserialize)]
struct GoalBreakdownPreviewDto {
    suggestions: Vec<GoalBreakdownSuggestionDto>,
}

#[tauri::command]
fn goal_breakdown_preview(
    state: State<'_, AppState>,
    base_url: String,
    
    goal_id: String,
    guidance: Option<String>,
) -> Result<Vec<GoalBreakdownSuggestionDto>, String> {
    let response = state.session.send_with_auth(&base_url, |client, token| {
        client
        .post(format!(
            "{}/ai/goals/{goal_id}/breakdowns/preview",
            base(&base_url)
        ))
        .bearer_auth(token)
        .json(&serde_json::json!({ "guidance": guidance }))
        
    })?;
    if !response.status().is_success() {
        return Err(focus_error(response));
    }
    let preview: GoalBreakdownPreviewDto = response.json().map_err(|error| error.to_string())?;
    Ok(preview.suggestions)
}

#[tauri::command]
fn goal_delete_milestone(
    state: State<'_, AppState>,
    base_url: String,
    
    goal_id: String,
    milestone_id: String,
    expected_version: i64,
) -> Result<(), String> {
    let response = state.session.send_with_auth(&base_url, |client, token| {
        client
        .delete(format!(
            "{}/goals/{goal_id}/milestones/{milestone_id}",
            base(&base_url)
        ))
        .bearer_auth(token)
        .header("Idempotency-Key", uuid::Uuid::new_v4().to_string())
        .header("If-Match", format!("\"v{expected_version}\""))
        
    })?;
    if !response.status().is_success() {
        return Err(focus_error(response));
    }
    Ok(())
}

#[derive(Debug, Serialize, Deserialize)]
struct FocusPageDto {
    items: Vec<FocusSessionDto>,
    next_cursor: Option<String>,
}

#[tauri::command]
fn focus_page(
    state: State<'_, AppState>,
    base_url: String,
    
    limit: Option<i64>,
    task_id: Option<String>,
    cursor: Option<String>,
) -> Result<FocusPageDto, String> {
    let mut url = format!(
        "{}/focus-sessions?limit={}",
        base(&base_url),
        limit.unwrap_or(20)
    );
    if let Some(task_id) = task_id.filter(|value| !value.is_empty()) {
        url.push_str("&task_id=");
        url.push_str(&urlencoding::encode(&task_id));
    }
    if let Some(cursor) = cursor.filter(|value| !value.is_empty()) {
        url.push_str("&cursor=");
        url.push_str(&urlencoding::encode(&cursor));
    }
    let response = state.session.send_with_auth(&base_url, |client, token| {
        client
        .get(url.as_str())
        .bearer_auth(token)
        
    })?;
    if !response.status().is_success() {
        return Err(focus_error(response));
    }
    response.json().map_err(|error| error.to_string())
}

#[tauri::command]
fn goal_delete(
    state: State<'_, AppState>,
    base_url: String,
    
    goal_id: String,
    expected_version: i64,
) -> Result<(), String> {
    let response = state.session.send_with_auth(&base_url, |client, token| {
        client
        .delete(format!("{}/goals/{goal_id}", base(&base_url)))
        .bearer_auth(token)
        .header("Idempotency-Key", uuid::Uuid::new_v4().to_string())
        .header("If-Match", format!("\"v{expected_version}\""))
        
    })?;
    if !response.status().is_success() {
        return Err(focus_error(response));
    }
    Ok(())
}

#[tauri::command]
fn goal_reorder_milestones(
    state: State<'_, AppState>,
    base_url: String,
    
    goal_id: String,
    expected_version: i64,
    milestone_ids: Vec<String>,
) -> Result<GoalDto, String> {
    let response = state.session.send_with_auth(&base_url, |client, token| {
        client
        .put(format!(
            "{}/goals/{goal_id}/milestones/order",
            base(&base_url)
        ))
        .bearer_auth(token)
        .header("Idempotency-Key", uuid::Uuid::new_v4().to_string())
        .json(&serde_json::json!({
            "expected_version": expected_version,
            "milestone_ids": milestone_ids,
        }))
        
    })?;
    if !response.status().is_success() {
        return Err(focus_error(response));
    }
    response.json().map_err(|error| error.to_string())
}

fn sanitize_report_filename(input: &str) -> String {
    let base = input.rsplit(['/', '\\']).next().unwrap_or_default();
    let mut cleaned: String = base
        .chars()
        .filter(|value| value.is_ascii_alphanumeric() || matches!(value, '.' | '-' | '_'))
        .collect();
    if cleaned.is_empty() {
        cleaned.push_str("focus-report");
    }
    let lower = cleaned.to_ascii_lowercase();
    let extension = if lower.ends_with(".json") {
        ".json"
    } else {
        ".csv"
    };
    if !lower.ends_with(".csv") && !lower.ends_with(".json") {
        cleaned.push_str(extension);
    }
    if cleaned.len() > 120 {
        cleaned.truncate(120 - extension.len());
        cleaned.push_str(extension);
    }
    cleaned
}

#[tauri::command]
fn focus_report_save(
    app: tauri::AppHandle,
    filename: String,
    content: String,
) -> Result<String, String> {
    let directory = app
        .path()
        .download_dir()
        .map_err(|error| error.to_string())?;
    std::fs::create_dir_all(&directory).map_err(|error| error.to_string())?;
    let path = directory.join(sanitize_report_filename(&filename));
    std::fs::write(&path, content).map_err(|error| error.to_string())?;
    Ok(path.to_string_lossy().into_owned())
}

#[tauri::command]
fn focus_report_save_as(
    app: tauri::AppHandle,
    filename: String,
    content: String,
) -> Result<Option<String>, String> {
    let selected = app
        .dialog()
        .file()
        .set_file_name(sanitize_report_filename(&filename))
        .add_filter("CSV", &["csv"])
        .add_filter("JSON", &["json"])
        .blocking_save_file();
    let Some(path) = selected else {
        return Ok(None);
    };
    let path = path.into_path().map_err(|error| error.to_string())?;
    std::fs::write(&path, content).map_err(|error| error.to_string())?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

#[derive(Debug, Serialize, Deserialize)]
struct NoteAttachmentDto {
    id: String,
    note_id: String,
    filename: String,
    content_type: String,
    size_bytes: i64,
    created_at: String,
}

#[derive(Deserialize)]
struct NoteAttachmentListDto {
    items: Vec<NoteAttachmentDto>,
}

fn attachment_mime(path: &Path) -> Option<&'static str> {
    match path
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase()
        .as_str()
    {
        "txt" => Some("text/plain"),
        "md" | "markdown" => Some("text/markdown"),
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "pdf" => Some("application/pdf"),
        _ => None,
    }
}

#[tauri::command]
fn note_attachment_list(
    state: State<'_, AppState>,
    base_url: String,
    
    note_id: String,
) -> Result<Vec<NoteAttachmentDto>, String> {
    let response = state.session.send_with_auth(&base_url, |client, token| {
        client
        .get(format!("{}/notes/{note_id}/attachments", base(&base_url)))
        .bearer_auth(token)
        
    })?;
    if !response.status().is_success() {
        return Err(focus_error(response));
    }
    let list: NoteAttachmentListDto = response.json().map_err(|error| error.to_string())?;
    Ok(list.items)
}

#[tauri::command]
fn note_attachment_upload(
    state: State<'_, AppState>,
    base_url: String,
    
    note_id: String,
    path: String,
) -> Result<NoteAttachmentDto, String> {
    let file_path = Path::new(&path);
    let mime =
        attachment_mime(file_path).ok_or_else(|| "UNSUPPORTED_ATTACHMENT_TYPE".to_string())?;
    let filename = file_path
        .file_name()
        .and_then(|value| value.to_str())
        .ok_or_else(|| "INVALID_ATTACHMENT".to_string())?
        .to_string();
    let bytes = std::fs::read(file_path).map_err(|error| error.to_string())?;
    let response = state.session.send_with_auth(&base_url, |client, token| {
        let part = reqwest::blocking::multipart::Part::bytes(bytes.clone())
            .file_name(filename.clone())
            .mime_str(mime)
            .expect("static attachment mime type");
        let form = reqwest::blocking::multipart::Form::new().part("file", part);
        client
            .post(format!("{}/notes/{note_id}/attachments", base(&base_url)))
            .bearer_auth(token)
            .header("Idempotency-Key", uuid::Uuid::new_v4().to_string())
            .multipart(form)
    })?;
    if !response.status().is_success() {
        if response.status() == reqwest::StatusCode::TOO_MANY_REQUESTS {
            let retry = response
                .headers()
                .get("retry-after")
                .and_then(|value| value.to_str().ok())
                .and_then(|value| value.parse::<u64>().ok())
                .unwrap_or(60);
            return Err(format!("429:ATTACHMENT_RATE_LIMITED:{retry}"));
        }
        return Err(focus_error(response));
    }
    response.json().map_err(|error| error.to_string())
}

fn content_matches(content_type: &str, bytes: &[u8]) -> bool {
    match content_type {
        "image/png" => bytes.starts_with(&[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
        "image/jpeg" => bytes.starts_with(&[0xFF, 0xD8, 0xFF]),
        "application/pdf" => bytes.starts_with(b"%PDF-"),
        "text/plain" | "text/markdown" => std::str::from_utf8(bytes).is_ok(),
        _ => false,
    }
}

fn fetch_attachment(
    session: &SessionManager,
    base_url: &str,
    note_id: &str,
    attachment_id: &str,
) -> Result<(String, Vec<u8>), String> {
    let url = format!("{}/notes/{note_id}/attachments/{attachment_id}", base(base_url));
    let response = session.send_with_auth(base_url, |client, token| {
        client.get(url.as_str()).bearer_auth(token)
    })?;
    if !response.status().is_success() {
        return Err(focus_error(response));
    }
    let content_type = response
        .headers()
        .get("content-type")
        .and_then(|value| value.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();
    if !content_type.starts_with("image/")
        && content_type != "text/plain"
        && content_type != "text/markdown"
        && content_type != "application/pdf"
    {
        return Err("400:UNSUPPORTED_ATTACHMENT_PREVIEW".into());
    }
    let bytes = response.bytes().map_err(|error| error.to_string())?;
    if bytes.len() > 5 * 1024 * 1024 {
        return Err("413:ATTACHMENT_TOO_LARGE".into());
    }
    if !content_matches(&content_type, &bytes) {
        return Err("415:ATTACHMENT_CONTENT_MISMATCH".into());
    }
    Ok((content_type, bytes.to_vec()))
}

#[tauri::command]
fn note_attachment_bytes(
    state: State<'_, AppState>,
    base_url: String,
    
    note_id: String,
    attachment_id: String,
) -> Result<Vec<u8>, String> {
    let (_, bytes) = fetch_attachment(&state.session, &base_url, &note_id, &attachment_id)?;
    Ok(bytes)
}

fn cleanup_old_attachments(directory: &std::path::Path) {
    let Ok(entries) = std::fs::read_dir(directory) else {
        return;
    };
    let cutoff =
        std::time::SystemTime::now().checked_sub(std::time::Duration::from_secs(24 * 60 * 60));
    for entry in entries.flatten() {
        let is_old = cutoff
            .and_then(|cutoff| {
                entry
                    .metadata()
                    .ok()?
                    .modified()
                    .ok()
                    .map(|time| time < cutoff)
            })
            .unwrap_or(false);
        if is_old {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}

#[tauri::command]
fn note_attachment_open(
    state: State<'_, AppState>,
    base_url: String,
    
    note_id: String,
    attachment_id: String,
) -> Result<String, String> {
    let (content_type, bytes) =
        fetch_attachment(&state.session, &base_url, &note_id, &attachment_id)?;
    let extension = match content_type.as_str() {
        "image/png" => "png",
        "image/jpeg" => "jpg",
        "application/pdf" => "pdf",
        "text/markdown" => "md",
        _ => "txt",
    };
    let safe_id: String = attachment_id
        .chars()
        .filter(|value| value.is_ascii_alphanumeric() || *value == '-')
        .collect();
    let directory = std::env::temp_dir().join("planna-attachments");
    std::fs::create_dir_all(&directory).map_err(|error| error.to_string())?;
    cleanup_old_attachments(&directory);
    let path = directory.join(format!("{safe_id}.{extension}"));
    std::fs::write(&path, bytes).map_err(|error| error.to_string())?;

    #[cfg(target_os = "windows")]
    let mut command = {
        let mut command = std::process::Command::new("cmd");
        command.args(["/C", "start", ""]).arg(&path);
        command
    };
    #[cfg(target_os = "macos")]
    let mut command = {
        let mut command = std::process::Command::new("open");
        command.arg(&path);
        command
    };
    #[cfg(all(unix, not(target_os = "macos")))]
    let mut command = {
        let mut command = std::process::Command::new("xdg-open");
        command.arg(&path);
        command
    };
    command.spawn().map_err(|error| error.to_string())?;
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
fn note_attachment_download(
    state: State<'_, AppState>,
    app: tauri::AppHandle,
    base_url: String,
    
    note_id: String,
    attachment_id: String,
) -> Result<Option<String>, String> {
    let response = state.session.send_with_auth(&base_url, |client, token| {
        client
        .get(format!(
            "{}/notes/{note_id}/attachments/{attachment_id}",
            base(&base_url)
        ))
        .bearer_auth(token)
        
    })?;
    if !response.status().is_success() {
        return Err(focus_error(response));
    }
    let content_type = response
        .headers()
        .get("content-type")
        .and_then(|value| value.to_str().ok())
        .unwrap_or("application/octet-stream")
        .to_string();
    let extension = match content_type.as_str() {
        "text/plain" => ".txt",
        "text/markdown" => ".md",
        "image/png" => ".png",
        "image/jpeg" => ".jpg",
        "application/pdf" => ".pdf",
        _ => "",
    };
    let bytes = response.bytes().map_err(|error| error.to_string())?;
    let selected = app
        .dialog()
        .file()
        .set_file_name(format!("attachment{extension}"))
        .blocking_save_file();
    let Some(path) = selected else {
        return Ok(None);
    };
    let path = path.into_path().map_err(|error| error.to_string())?;
    std::fs::write(&path, bytes).map_err(|error| error.to_string())?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

#[tauri::command]
fn note_attachment_delete(
    state: State<'_, AppState>,
    base_url: String,
    
    note_id: String,
    attachment_id: String,
) -> Result<(), String> {
    let response = state.session.send_with_auth(&base_url, |client, token| {
        client
        .delete(format!(
            "{}/notes/{note_id}/attachments/{attachment_id}",
            base(&base_url)
        ))
        .bearer_auth(token)
        
    })?;
    if !response.status().is_success() {
        return Err(focus_error(response));
    }
    Ok(())
}

#[tauri::command]
fn note_attachment_pick(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let selected = app
        .dialog()
        .file()
        .add_filter("Attachments", &["txt", "md", "png", "jpg", "jpeg", "pdf"])
        .blocking_pick_file();
    let Some(path) = selected else {
        return Ok(None);
    };
    let path = path.into_path().map_err(|error| error.to_string())?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

#[derive(Debug, Serialize, Deserialize)]
struct WorkdayDayDto {
    date: String,
    kind: String,
}

#[derive(Deserialize)]
struct WorkdayDaysDto {
    days: Vec<WorkdayDayDto>,
}

#[tauri::command]
fn workday_days(
    state: State<'_, AppState>,
    base_url: String,
    
    from: String,
    to: String,
    jurisdiction: Option<String>,
) -> Result<Vec<WorkdayDayDto>, String> {
    let mut url = format!("{}/calendar/workdays?from={from}&to={to}", base(&base_url));
    if let Some(jurisdiction) = jurisdiction.filter(|value| !value.is_empty()) {
        url.push_str("&jurisdiction=");
        url.push_str(&urlencoding::encode(&jurisdiction));
    }
    let response = state.session.send_with_auth(&base_url, |client, token| {
        client
        .get(url.as_str())
        .bearer_auth(token)
        
    })?;
    if !response.status().is_success() {
        return Err(focus_error(response));
    }
    let body: WorkdayDaysDto = response.json().map_err(|error| error.to_string())?;
    Ok(body.days)
}

#[tauri::command]
fn workday_override_set(
    state: State<'_, AppState>,
    base_url: String,
    
    date: String,
    kind: String,
    jurisdiction: Option<String>,
) -> Result<(), String> {
    let response = state.session.send_with_auth(&base_url, |client, token| {
        client
        .put(format!(
            "{}/calendar/workday-overrides/{date}",
            base(&base_url)
        ))
        .bearer_auth(token)
        .json(&serde_json::json!({
            "jurisdiction": jurisdiction,
            "kind": kind,
        }))
        
    })?;
    if !response.status().is_success() {
        return Err(focus_error(response));
    }
    Ok(())
}

#[tauri::command]
fn workday_override_clear(
    state: State<'_, AppState>,
    base_url: String,
    
    date: String,
    jurisdiction: Option<String>,
) -> Result<(), String> {
    let mut url = format!("{}/calendar/workday-overrides/{date}", base(&base_url));
    if let Some(jurisdiction) = jurisdiction.filter(|value| !value.is_empty()) {
        url.push_str("?jurisdiction=");
        url.push_str(&urlencoding::encode(&jurisdiction));
    }
    let response = state.session.send_with_auth(&base_url, |client, token| {
        client
        .delete(url.as_str())
        .bearer_auth(token)
        
    })?;
    if !response.status().is_success() {
        return Err(focus_error(response));
    }
    Ok(())
}

#[derive(Deserialize, Serialize)]
struct WorkdayImportItem {
    date: String,
    kind: String,
    note: Option<String>,
}

#[tauri::command]
fn workday_import(
    state: State<'_, AppState>,
    base_url: String,
    
    jurisdiction: Option<String>,
    items: Vec<WorkdayImportItem>,
) -> Result<(), String> {
    let response = state.session.send_with_auth(&base_url, |client, token| {
        client
        .post(format!(
            "{}/calendar/workday-overrides/import",
            base(&base_url)
        ))
        .bearer_auth(token)
        .json(&serde_json::json!({
            "jurisdiction": jurisdiction,
            "overrides": items,
        }))
        
    })?;
    if !response.status().is_success() {
        return Err(focus_error(response));
    }
    Ok(())
}

#[tauri::command]
fn outbox_issues(state: State<'_, AppState>) -> Result<Vec<OutboxIssueDto>, String> {
    let store = state.store.lock().map_err(|_| "store lock poisoned")?;
    let entries = store
        .pending_mutations(1000)
        .map_err(|error| error.to_string())?;
    Ok(entries
        .into_iter()
        .filter(|entry| entry.attempts > 0)
        .map(|entry| OutboxIssueDto {
            mutation_id: entry.mutation_id,
            entity_type: entry.entity_type,
            entity_id: entry.entity_id,
            operation: entry.operation,
            attempts: entry.attempts,
            last_error: entry.last_error,
        })
        .collect())
}

#[tauri::command]
fn discard_mutation(state: State<'_, AppState>, mutation_id: String) -> Result<bool, String> {
    let store = state.store.lock().map_err(|_| "store lock poisoned")?;
    let before = store
        .pending_mutations(1000)
        .map_err(|error| error.to_string())?
        .iter()
        .any(|entry| entry.mutation_id == mutation_id);
    if !before {
        return Ok(false);
    }
    store
        .remove_mutation(&mutation_id)
        .map_err(|error| error.to_string())?;
    Ok(true)
}

#[tauri::command]
fn outbox_status(state: State<'_, AppState>) -> Result<OutboxStatusDto, String> {
    let store = state.store.lock().map_err(|_| "store lock poisoned")?;
    let entries = store
        .pending_mutations(1000)
        .map_err(|error| error.to_string())?;
    Ok(OutboxStatusDto {
        pending: entries.len() as i64,
        failed: entries.iter().filter(|entry| entry.attempts > 0).count() as i64,
    })
}

#[tauri::command]
fn run_sync(
    state: State<'_, AppState>,
    base_url: String,
    device_id: String,
) -> Result<SyncOutcome, String> {
    let result = {
        let mut store = state.store.lock().map_err(|_| "store lock poisoned")?;
        let mut transport = HttpTransport::new(base_url, state.session.clone());
        sync_with_retry(&mut store, &mut transport, &device_id, 10, 3, |attempt| {
            std::thread::sleep(std::time::Duration::from_millis(
                500 * 2u64.pow(attempt.min(4)),
            ));
        })
        .map_err(|error| error.to_string())
    };
    state.reminders.wake();
    result
}

fn http_client() -> reqwest::blocking::Client {
    reqwest::blocking::Client::builder()
        .timeout(std::time::Duration::from_secs(20))
        .build()
        .unwrap_or_else(|_| reqwest::blocking::Client::new())
}

fn base(base_url: &str) -> String {
    base_url.trim_end_matches('/').to_string()
}

fn current_platform() -> &'static str {
    if cfg!(target_os = "windows") {
        "windows"
    } else if cfg!(target_os = "macos") {
        "macos"
    } else {
        "linux"
    }
}

fn auth_error(response: reqwest::blocking::Response) -> String {
    let status = response.status().as_u16();
    let retry = response
        .headers()
        .get("retry-after")
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.parse::<u64>().ok());
    let code = response
        .json::<serde_json::Value>()
        .ok()
        .and_then(|body| {
            body.get("error")
                .and_then(|error| error.get("code"))
                .and_then(|code| code.as_str())
                .map(str::to_string)
        })
        .unwrap_or_else(|| "HTTP_ERROR".to_string());
    match retry {
        Some(seconds) if status == 429 => format!("{status}:{code}:{seconds}"),
        _ => format!("{status}:{code}"),
    }
}

fn request_email_challenge(
    base_url: &str,
    path: &str,
    email: &str,
    device_id: &str,
) -> Result<String, String> {
    let response = http_client()
        .post(format!("{}{}", base(base_url), path))
        .header("Idempotency-Key", uuid::Uuid::new_v4().to_string())
        .header("X-Device-Id", device_id)
        .json(&serde_json::json!({ "email": email }))
        .send()
        .map_err(|_| "NETWORK_ERROR".to_string())?;
    if !response.status().is_success() {
        return Err(auth_error(response));
    }
    let body: serde_json::Value = response.json().map_err(|_| "INVALID_RESPONSE".to_string())?;
    Ok(body
        .get("expires_at")
        .and_then(|value| value.as_str())
        .unwrap_or_default()
        .to_string())
}

#[tauri::command]
fn request_login_code(
    base_url: String,
    email: String,
    device_id: String,
) -> Result<String, String> {
    request_email_challenge(&base_url, "/auth/login/code/challenges", &email, &device_id)
}

#[tauri::command]
fn request_register_code(
    base_url: String,
    email: String,
    device_id: String,
) -> Result<String, String> {
    request_email_challenge(&base_url, "/auth/register/challenges", &email, &device_id)
}

#[tauri::command]
fn request_password_reset_code(
    base_url: String,
    email: String,
    device_id: String,
) -> Result<String, String> {
    request_email_challenge(&base_url, "/auth/password/reset/challenges", &email, &device_id)
}

#[derive(Deserialize)]
struct RegistrationResponse {
    user: AuthUser,
}

#[tauri::command]
fn register_account(
    base_url: String,
    nickname: String,
    email: String,
    password: String,
    code: String,
    device_id: String,
) -> Result<AuthUser, String> {
    let response = http_client()
        .post(format!("{}/auth/register", base(&base_url)))
        .header("Idempotency-Key", uuid::Uuid::new_v4().to_string())
        .header("X-Device-Id", device_id)
        .json(&serde_json::json!({
            "nickname": nickname,
            "email": email,
            "password": password,
            "code": code
        }))
        .send()
        .map_err(|_| "NETWORK_ERROR".to_string())?;
    if !response.status().is_success() {
        return Err(auth_error(response));
    }
    let body: RegistrationResponse =
        response.json().map_err(|_| "INVALID_RESPONSE".to_string())?;
    Ok(body.user)
}

#[tauri::command]
fn reset_password(
    base_url: String,
    email: String,
    password: String,
    code: String,
    device_id: String,
) -> Result<AuthUser, String> {
    let response = http_client()
        .post(format!("{}/auth/password/reset", base(&base_url)))
        .header("Idempotency-Key", uuid::Uuid::new_v4().to_string())
        .header("X-Device-Id", device_id)
        .json(&serde_json::json!({
            "email": email,
            "password": password,
            "code": code
        }))
        .send()
        .map_err(|_| "NETWORK_ERROR".to_string())?;
    if !response.status().is_success() {
        return Err(auth_error(response));
    }
    let body: RegistrationResponse =
        response.json().map_err(|_| "INVALID_RESPONSE".to_string())?;
    Ok(body.user)
}

#[tauri::command]
fn change_password(
    state: State<'_, AppState>,
    base_url: String,
    current_password: String,
    new_password: String,
    device_id: String,
) -> Result<AuthUser, String> {
    let url = format!("{}/auth/password/change", base(&base_url));
    let idempotency_key = uuid::Uuid::new_v4().to_string();
    let response = state.session.send_with_auth(&base_url, |client, token| {
        client
            .post(url.as_str())
            .bearer_auth(token)
            .header("Idempotency-Key", idempotency_key.as_str())
            .header("X-Device-Id", device_id.as_str())
            .json(&serde_json::json!({
                "current_password": current_password,
                "new_password": new_password
            }))
    })?;
    if !response.status().is_success() {
        return Err(auth_error(response));
    }
    let body: RegistrationResponse =
        response.json().map_err(|_| "INVALID_RESPONSE".to_string())?;
    Ok(body.user)
}

#[tauri::command]
fn request_email_change_code(
    state: State<'_, AppState>,
    base_url: String,
    new_email: String,
    current_password: String,
    device_id: String,
) -> Result<String, String> {
    let url = format!("{}/auth/email/change/challenges", base(&base_url));
    let idempotency_key = uuid::Uuid::new_v4().to_string();
    let response = state.session.send_with_auth(&base_url, |client, token| {
        client
            .post(url.as_str())
            .bearer_auth(token)
            .header("Idempotency-Key", idempotency_key.as_str())
            .header("X-Device-Id", device_id.as_str())
            .json(&serde_json::json!({
                "new_email": new_email,
                "current_password": current_password
            }))
    })?;
    if !response.status().is_success() {
        return Err(auth_error(response));
    }
    let body: serde_json::Value = response.json().map_err(|_| "INVALID_RESPONSE".to_string())?;
    Ok(body
        .get("expires_at")
        .and_then(|value| value.as_str())
        .unwrap_or_default()
        .to_string())
}

#[tauri::command]
fn change_email(
    state: State<'_, AppState>,
    base_url: String,
    new_email: String,
    current_password: String,
    code: String,
    device_id: String,
) -> Result<AuthUser, String> {
    let url = format!("{}/auth/email/change", base(&base_url));
    let idempotency_key = uuid::Uuid::new_v4().to_string();
    let response = state.session.send_with_auth(&base_url, |client, token| {
        client
            .post(url.as_str())
            .bearer_auth(token)
            .header("Idempotency-Key", idempotency_key.as_str())
            .header("X-Device-Id", device_id.as_str())
            .json(&serde_json::json!({
                "new_email": new_email,
                "current_password": current_password,
                "code": code
            }))
    })?;
    if !response.status().is_success() {
        return Err(auth_error(response));
    }
    let body: RegistrationResponse =
        response.json().map_err(|_| "INVALID_RESPONSE".to_string())?;
    Ok(body.user)
}

fn complete_login(
    state: &AppState,
    base_url: &str,
    tokens: AuthTokens,
) -> Result<SessionDto, String> {
    let profile = tokens.user.clone();
    let mut store = state
        .store
        .lock()
        .map_err(|_| "store lock poisoned".to_string())?;
    if let Some(existing) = store.account_binding().map_err(|error| error.to_string())?
        && existing.user_id != profile.id
    {
        return Err("ACCOUNT_MISMATCH".to_string());
    }
    let snapshot = state.session.install_login(base_url, tokens)?;
    let binding = profile.account_binding(&now());
    if let Err(error) = store.bind_account(&binding) {
        let _ = state.session.clear_local(Some(&profile.id));
        return Err(format!("ACCOUNT_BINDING_FAILED: {error}"));
    }
    Ok(snapshot)
}

#[tauri::command]
fn login_with_password(
    state: State<'_, AppState>,
    base_url: String,
    email: String,
    password: String,
    device_name: String,
    device_id: String,
) -> Result<SessionDto, String> {
    let response = http_client()
        .post(format!("{}/auth/login", base(&base_url)))
        .header("X-Device-Id", device_id)
        .json(&serde_json::json!({
            "email": email,
            "password": password,
            "device_name": device_name,
            "platform": current_platform()
        }))
        .send()
        .map_err(|_| "NETWORK_ERROR".to_string())?;
    if !response.status().is_success() {
        return Err(auth_error(response));
    }
    let tokens: AuthTokens = response.json().map_err(|_| "INVALID_RESPONSE".to_string())?;
    complete_login(&state, &base_url, tokens)
}

#[tauri::command]
fn login_with_code(
    state: State<'_, AppState>,
    base_url: String,
    email: String,
    code: String,
    device_name: String,
    device_id: String,
) -> Result<SessionDto, String> {
    let response = http_client()
        .post(format!("{}/auth/login/code", base(&base_url)))
        .header("X-Device-Id", device_id)
        .json(&serde_json::json!({
            "email": email,
            "code": code,
            "device_name": device_name,
            "platform": current_platform()
        }))
        .send()
        .map_err(|_| "NETWORK_ERROR".to_string())?;
    if !response.status().is_success() {
        return Err(auth_error(response));
    }
    let tokens: AuthTokens = response.json().map_err(|_| "INVALID_RESPONSE".to_string())?;
    complete_login(&state, &base_url, tokens)
}

#[tauri::command]
fn restore_session(state: State<'_, AppState>, base_url: String) -> Result<SessionDto, String> {
    let binding = {
        let store = state
            .store
            .lock()
            .map_err(|_| "store lock poisoned".to_string())?;
        store.account_binding().map_err(|error| error.to_string())?
    };
    let bound_user = binding.map(|value| AuthUser {
        id: value.user_id,
        email: value.email,
        nickname: value.nickname,
    });
    let snapshot = state.session.restore(&base_url, bound_user.as_ref())?;
    if let Some(user) = &snapshot.user {
        let mut store = state
            .store
            .lock()
            .map_err(|_| "store lock poisoned".to_string())?;
        let binding = user.account_binding(&now());
        if let Err(error) = store.bind_account(&binding) {
            let _ = state.session.clear_local(Some(&user.id));
            return Err(match error {
                planna_desktop_core::StoreError::AccountConflict => {
                    "ACCOUNT_MISMATCH".to_string()
                }
                other => format!("ACCOUNT_BINDING_FAILED: {other}"),
            });
        }
    }
    Ok(snapshot)
}

#[tauri::command]
fn session_snapshot(state: State<'_, AppState>) -> SessionDto {
    state.session.snapshot()
}

#[tauri::command]
fn account_binding(state: State<'_, AppState>) -> Result<Option<AuthUser>, String> {
    let store = state
        .store
        .lock()
        .map_err(|_| "store lock poisoned".to_string())?;
    Ok(store
        .account_binding()
        .map_err(|error| error.to_string())?
        .map(|binding| AuthUser {
            id: binding.user_id,
            email: binding.email,
            nickname: binding.nickname,
        }))
}

#[tauri::command]
fn sign_out_server(state: State<'_, AppState>, base_url: String) -> Result<(), String> {
    let bound_user = {
        let store = state
            .store
            .lock()
            .map_err(|_| "store lock poisoned".to_string())?;
        store
            .account_binding()
            .map_err(|error| error.to_string())?
            .map(|binding| binding.user_id)
    };
    state.session.sign_out(&base_url, bound_user.as_deref())
}

#[derive(Debug, Serialize, Deserialize)]
struct DeviceSessionDto {
    id: String,
    device_name: String,
    platform: String,
    version: i64,
    created_at: String,
    is_current: bool,
}

#[derive(Deserialize)]
struct DeviceSessionPage {
    #[serde(default)]
    devices: Vec<DeviceSessionDto>,
}

#[tauri::command]
fn list_devices(
    state: State<'_, AppState>,
    base_url: String,
) -> Result<Vec<DeviceSessionDto>, String> {
    let url = format!("{}/auth/devices?limit=200", base(&base_url));
    let response = state.session.send_with_auth(&base_url, |client, token| {
        client.get(url.as_str()).bearer_auth(token)
    })?;
    if !response.status().is_success() {
        return Err(format!("HTTP {}", response.status().as_u16()));
    }
    let page: DeviceSessionPage = response.json().map_err(|_| "INVALID_RESPONSE".to_string())?;
    Ok(page.devices)
}

#[tauri::command]
fn revoke_device(
    state: State<'_, AppState>,
    base_url: String,
    device_id: String,
    expected_version: i64,
) -> Result<(), String> {
    if device_id.is_empty() || expected_version < 1 {
        return Err("INVALID_DEVICE".to_string());
    }
    let url = format!("{}/auth/devices/{device_id}/revoke", base(&base_url));
    let response = state.session.send_with_auth(&base_url, |client, token| {
        client
            .post(url.as_str())
            .bearer_auth(token)
            .header("Idempotency-Key", uuid::Uuid::new_v4().to_string())
            .header("If-Match", format!("\"v{expected_version}\""))
    })?;
    if !response.status().is_success() {
        return Err(format!("HTTP {}", response.status().as_u16()));
    }
    Ok(())
}

#[tauri::command]
fn sign_out_local(state: State<'_, AppState>) -> Result<(), String> {
    let bound_user = {
        let store = state
            .store
            .lock()
            .map_err(|_| "store lock poisoned".to_string())?;
        store
            .account_binding()
            .map_err(|error| error.to_string())?
            .map(|binding| binding.user_id)
    };
    state.session.clear_local(bound_user.as_deref())
}
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(
            tauri_plugin_autostart::Builder::new()
                .app_name("Planna")
                .arg("--autostart")
                .build(),
        )
        .setup(|app| {
            let directory = app
                .path()
                .app_data_dir()
                .map_err(|error| format!("app data dir unavailable: {error}"))?;
            std::fs::create_dir_all(&directory)
                .map_err(|error| format!("cannot create app data dir: {error}"))?;
            let db_path = directory.join("planna.db");
            let store = Store::open(&db_path)
                .map_err(|error| format!("cannot open local store: {error}"))?;
            store
                .upsert_list("list-inbox", "收集箱", "inbox", 1)
                .map_err(|error| format!("cannot ensure inbox list: {error}"))?;
            background::install(app, &store)?;
            let reminders = reminder::ReminderHost::start(app.handle().clone(), db_path)?;
            app.manage(AppState {
                store: Mutex::new(store),
                reminders,
                session: Arc::new(SessionManager::new()),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            list_tasks,
            list_all_tasks,
            list_task_lists,
            create_project_list,
            update_project_list,
            delete_project_list,
            update_task_status,
            update_task,
            delete_task,
            create_task,
            list_steps,
            create_step,
            update_step,
            delete_step,
            list_tags,
            create_tag,
            list_task_tags,
            set_task_tags,
            pending_mutations,
            list_habits,
            notes_local,
            note_local_create,
            note_local_update,
            note_local_delete,
            notes_trash,
            note_local_restore,
            note_local_purge,
            notes_trash_empty,
            list_note_folders,
            create_note_folder,
            rename_note_folder,
            delete_note_folder,
            move_note_to_folder,
            note_attachment_list,
            note_attachment_upload,
            note_attachment_download,
            note_attachment_delete,
            note_attachment_pick,
            note_attachment_bytes,
            note_attachment_open,
            workday_days,
            workday_override_set,
            workday_override_clear,
            workday_import,
            create_habit,
            update_habit,
            update_habit_log_journal,
            delete_habit,
            upsert_habit_log,
            list_habit_logs,
            outbox_status,
            focus_list,
            focus_start,
            focus_update,
            goal_list,
            goal_create,
            goal_update,
            goal_add_milestone,
            goal_update_milestone,
            goal_breakdown_preview,
            goal_delete_milestone,
            goal_delete,
            goal_reorder_milestones,
            focus_report_save,
            focus_report_save_as,
            focus_stats,
            focus_page,
            note_list,
            note_create,
            note_update,
            note_delete,
            outbox_issues,
            discard_mutation,
            list_conflicts,
            export_conflicts,
            resolve_conflict,
            run_sync,
            request_register_code,
            register_account,
            request_password_reset_code,
            reset_password,
            change_password,
            request_email_change_code,
            change_email,
            request_login_code,
            login_with_password,
            login_with_code,
            restore_session,
            session_snapshot,
            account_binding,
            list_devices,
            revoke_device,
            sign_out_server,
            sign_out_local,
            reminder::reminder_snapshot,
            reminder::reminder_settings_update,
            reminder::reminder_snooze,
            reminder::reminder_mark_read,
            reminder::reminder_permission_request,
            reminder::reminder_test,
            background::window_settings_get,
            background::window_settings_update,
            background::window_close_choice
        ])
        .run(tauri::generate_context!())
        .expect("error while running Planna desktop");
}

#[cfg(test)]
mod report_tests {
    use super::{content_matches, sanitize_report_filename};

    #[test]
    fn keeps_simple_csv_and_json_names() {
        assert_eq!(
            sanitize_report_filename("planna-focus-2026-11-22.csv"),
            "planna-focus-2026-11-22.csv"
        );
        assert_eq!(
            sanitize_report_filename("planna-focus-2026-11-22.json"),
            "planna-focus-2026-11-22.json"
        );
    }

    #[test]
    fn validates_preview_content_signatures() {
        assert!(content_matches(
            "image/png",
            &[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]
        ));
        assert!(content_matches("image/jpeg", &[0xFF, 0xD8, 0xFF, 0xE0]));
        assert!(content_matches("application/pdf", b"%PDF-1.7"));
        assert!(content_matches("text/plain", "hello".as_bytes()));
        assert!(content_matches("text/markdown", "# hi".as_bytes()));
        assert!(!content_matches("image/png", b"not a png"));
        assert!(!content_matches("application/pdf", b"<html>"));
        assert!(!content_matches("text/plain", &[0xFF, 0xFE]));
        assert!(!content_matches("application/zip", b"PK"));
    }

    #[test]
    fn strips_paths_and_unsafe_characters() {
        assert_eq!(sanitize_report_filename("../evil name.csv"), "evilname.csv");
        assert_eq!(
            sanitize_report_filename("C:\\Users\\me\\report"),
            "report.csv"
        );
    }

    #[test]
    fn falls_back_for_empty_and_caps_length() {
        assert_eq!(sanitize_report_filename(""), "focus-report.csv");
        let long = "a".repeat(200);
        let name = sanitize_report_filename(&long);
        assert!(name.len() <= 120);
        assert!(name.ends_with(".csv"));
        let long_json = "a".repeat(200) + ".json";
        let json = sanitize_report_filename(&long_json);
        assert!(json.len() <= 120);
        assert!(json.ends_with(".json"));
    }
}
