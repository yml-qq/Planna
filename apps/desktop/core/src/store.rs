use rusqlite::{Connection, OptionalExtension, Transaction, params};
use serde::{Deserialize, Serialize};

#[derive(Debug)]
pub enum StoreError {
    Sqlite(rusqlite::Error),
    Validation(&'static str),
    Conflict { server_version: i64 },
    AccountConflict,
}

impl std::fmt::Display for StoreError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            StoreError::Sqlite(err) => write!(f, "sqlite: {err}"),
            StoreError::Validation(message) => write!(f, "validation: {message}"),
            StoreError::Conflict { server_version } => {
                write!(f, "conflict: server version {server_version}")
            }
            StoreError::AccountConflict => {
                write!(f, "account conflict: local data is bound to another account")
            }
        }
    }
}

impl std::error::Error for StoreError {}

impl From<rusqlite::Error> for StoreError {
    fn from(value: rusqlite::Error) -> Self {
        StoreError::Sqlite(value)
    }
}

pub type StoreResult<T> = Result<T, StoreError>;

/// The single account that owns this local SQLite database.
///
/// Logging out deliberately keeps this row so a different account cannot bind to the same
/// local tasks or outbox. Credentials are never stored here.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AccountBinding {
    pub user_id: String,
    pub email: String,
    pub nickname: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NewTask {
    pub id: String,
    pub list_id: String,
    pub title: String,
    pub time_zone: String,
    pub all_day: bool,
    pub due_at: Option<String>,
    pub due_local_date: Option<String>,
    pub start_at: Option<String>,
    pub priority: i64,
    pub reminder_at: Option<String>,
}

impl NewTask {
    fn validate(&self) -> StoreResult<()> {
        if self.id.is_empty() || self.list_id.is_empty() {
            return Err(StoreError::Validation("id and list_id are required"));
        }
        if self.title.trim().is_empty() || self.title.chars().count() > 500 {
            return Err(StoreError::Validation("title must be 1..=500 characters"));
        }
        if self.time_zone.is_empty() {
            return Err(StoreError::Validation("time_zone is required"));
        }
        if !(0..=4).contains(&self.priority) {
            return Err(StoreError::Validation("priority must be 0..=4"));
        }
        match (self.all_day, &self.due_at, &self.due_local_date) {
            (true, Some(_), _) => Err(StoreError::Validation("all-day tasks cannot have due_at")),
            (true, None, None) => Err(StoreError::Validation("all-day tasks need due_local_date")),
            (false, _, Some(_)) => Err(StoreError::Validation(
                "timed tasks cannot have due_local_date",
            )),
            _ => Ok(()),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct TaskPatch {
    pub title: Option<String>,
    pub description: Option<String>,
    pub status: Option<String>,
    pub priority: Option<i64>,
    pub list_id: Option<String>,
    pub all_day: Option<bool>,
    pub due_local_date: Option<Option<String>>,
    pub start_at: Option<Option<String>>,
    pub due_at: Option<Option<String>>,
    pub reminder_at: Option<Option<String>>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct StoredList {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub version: i64,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub color: Option<String>,
    #[serde(default)]
    pub icon: Option<String>,
    #[serde(default, rename = "parent_id")]
    pub parent_id: Option<String>,
    #[serde(default = "default_list_layout")]
    pub layout: String,
    #[serde(default)]
    pub sort_order: f64,
}

fn default_list_layout() -> String {
    "list".to_string()
}

#[derive(Debug, Clone, PartialEq)]
pub struct NewProjectList {
    pub id: String,
    pub name: String,
    pub description: String,
    pub color: Option<String>,
    pub icon: Option<String>,
    pub parent_id: Option<String>,
    pub layout: String,
    pub sort_order: f64,
}

impl NewProjectList {
    fn validate(&self) -> StoreResult<()> {
        let name = self.name.trim();
        let name_length = name.chars().count();
        if self.id.is_empty() || !(1..=120).contains(&name_length) {
            return Err(StoreError::Validation("invalid project list id or name"));
        }
        if self.description.chars().count() > 2000 {
            return Err(StoreError::Validation("project list description is too long"));
        }
        if !matches!(self.layout.as_str(), "list" | "table" | "card" | "calendar") {
            return Err(StoreError::Validation("invalid project list layout"));
        }
        if !self.sort_order.is_finite() {
            return Err(StoreError::Validation("invalid project list sort order"));
        }
        if let Some(color) = &self.color
            && !valid_hex_color(color)
        {
            return Err(StoreError::Validation("invalid project list color"));
        }
        if let Some(icon) = &self.icon
            && !valid_list_icon(icon)
        {
            return Err(StoreError::Validation("invalid project list icon"));
        }
        Ok(())
    }
}

fn valid_hex_color(value: &str) -> bool {
    value.len() == 7
        && value.starts_with('#')
        && value[1..].chars().all(|ch| ch.is_ascii_hexdigit())
}

fn valid_list_icon(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 40
        && value
            .chars()
            .all(|ch| ch.is_ascii_lowercase() || ch.is_ascii_digit() || ch == '-')
}


#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct StoredTask {
    pub id: String,
    pub list_id: String,
    pub title: String,
    #[serde(default)]
    pub description: String,
    pub status: String,
    #[serde(default)]
    pub priority: i64,
    #[serde(default)]
    pub all_day: bool,
    #[serde(default)]
    pub time_zone: String,
    pub due_at: Option<String>,
    pub due_local_date: Option<String>,
    #[serde(default)]
    pub start_at: Option<String>,
    pub version: i64,
    #[serde(default)]
    pub updated_at: String,
    pub deleted_at: Option<String>,
    #[serde(default, skip_serializing, skip_deserializing)]
    pub reminder_at: Option<String>,
}

pub fn default_habit_icon() -> String {
    "😊".to_string()
}

pub fn default_goal_type() -> String {
    "once".to_string()
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub struct NewHabit {
    pub id: String,
    pub title: String,
    pub schedule_type: String,
    #[serde(default)]
    pub weekdays: Option<Vec<i16>>,
    pub target_quantity: i64,
    pub unit: String,
    pub time_zone: String,
    #[serde(default = "default_habit_icon")]
    pub icon: String,
    #[serde(default = "default_goal_type")]
    pub goal_type: String,
    #[serde(default)]
    pub start_date: String,
    #[serde(default)]
    pub duration_days: Option<i64>,
    #[serde(default)]
    pub reminder_time: Option<String>,
    #[serde(default = "default_true")]
    pub auto_log: bool,
}

impl Default for NewHabit {
    fn default() -> Self {
        Self {
            id: String::new(),
            title: String::new(),
            schedule_type: "daily".to_string(),
            weekdays: None,
            target_quantity: 1,
            unit: "count".to_string(),
            time_zone: "UTC".to_string(),
            icon: default_habit_icon(),
            goal_type: default_goal_type(),
            start_date: String::new(),
            duration_days: None,
            reminder_time: None,
            auto_log: true,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub struct StoredHabit {
    pub id: String,
    pub title: String,
    pub schedule_type: String,
    #[serde(default)]
    pub weekdays: Option<Vec<i16>>,
    pub target_quantity: i64,
    pub unit: String,
    pub time_zone: String,
    #[serde(default)]
    pub paused_at: Option<String>,
    pub version: i64,
    #[serde(default)]
    pub updated_at: String,
    #[serde(default)]
    pub deleted_at: Option<String>,
    #[serde(default = "default_habit_icon")]
    pub icon: String,
    #[serde(default = "default_goal_type")]
    pub goal_type: String,
    #[serde(default)]
    pub start_date: String,
    #[serde(default)]
    pub duration_days: Option<i64>,
    #[serde(default)]
    pub reminder_time: Option<String>,
    #[serde(default = "default_true")]
    pub auto_log: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub struct StoredHabitLog {
    pub id: String,
    pub habit_id: String,
    pub log_date: String,
    pub quantity: i64,
    pub status: String,
    pub version: i64,
    #[serde(default)]
    pub updated_at: String,
    #[serde(default)]
    pub note: String,
    #[serde(default)]
    pub mood: Option<i64>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct HabitPatchLocal {
    pub title: Option<String>,
    pub schedule_type: Option<String>,
    pub weekdays: Option<Vec<i16>>,
    pub target_quantity: Option<i64>,
    pub unit: Option<String>,
    pub paused: Option<bool>,
    pub icon: Option<String>,
    pub goal_type: Option<String>,
    pub start_date: Option<String>,
    pub duration_days: Option<i64>,
    pub clear_duration: bool,
    pub reminder_time: Option<String>,
    pub clear_reminder: bool,
    pub auto_log: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ConflictEntry {
    pub mutation_id: String,
    pub entity_type: String,
    pub entity_id: String,
    pub server_entity: String,
    pub server_version: i64,
    pub created_at: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct NewNote {
    pub id: String,
    #[serde(default)]
    pub title: String,
    pub content: String,
    #[serde(default)]
    pub task_id: Option<String>,
    /// Local-only directory assignment; never queued in note sync payloads.
    #[serde(default)]
    pub folder_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct NotePatch {
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub content: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct StoredNote {
    pub id: String,
    pub title: String,
    pub content: String,
    #[serde(default)]
    pub task_id: Option<String>,
    pub version: i64,
    #[serde(default)]
    pub created_at: String,
    pub updated_at: String,
    #[serde(default)]
    pub deleted_at: Option<String>,
    #[serde(default)]
    pub folder_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub struct StoredNoteFolder {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub parent_id: Option<String>,
    #[serde(default)]
    pub sort_order: i64,
    #[serde(default)]
    pub created_at: String,
    #[serde(default)]
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NewStep {
    pub id: String,
    pub task_id: String,
    pub title: String,
    #[serde(default)]
    pub position: f64,
    #[serde(default)]
    pub estimate_minutes: Option<i64>,
    #[serde(default)]
    pub reminder_at: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct StepPatchLocal {
    pub title: Option<String>,
    pub is_done: Option<bool>,
    pub position: Option<f64>,
    pub estimate_minutes: Option<Option<i64>>,
    pub reminder_at: Option<Option<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct StoredStep {
    pub id: String,
    pub task_id: String,
    pub title: String,
    pub is_done: bool,
    pub position: f64,
    pub estimate_minutes: Option<i64>,
    pub version: i64,
    #[serde(default)]
    pub updated_at: String,
    #[serde(default)]
    pub deleted_at: Option<String>,
    #[serde(default, skip_serializing, skip_deserializing)]
    pub reminder_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NewTag {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub description: String,
    pub color: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct StoredTag {
    pub id: String,
    pub name: String,
    pub description: String,
    pub color: String,
    pub version: i64,
    pub created_at: String,
    pub updated_at: String,
    #[serde(default)]
    pub deleted_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct TaskTag {
    pub task_id: String,
    pub tag_id: String,
}

#[derive(Debug, Clone)]
pub struct OutboxEntry {
    pub mutation_id: String,
    pub entity_type: String,
    pub entity_id: String,
    pub operation: String,
    pub payload: String,
    pub request_hash: String,
    pub base_version: i64,
    pub created_at: String,
    pub attempts: i64,
    pub last_error: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Change {
    pub entity_type: String,
    pub entity_id: String,
    pub operation: String,
    pub entity_version: i64,
    pub payload: String,
}

#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct PullOutcome {
    pub applied: usize,
    pub skipped_stale: usize,
}

pub struct Store {
    connection: Connection,
}

impl Store {
    pub fn open_in_memory() -> StoreResult<Self> {
        Self::from_connection(Connection::open_in_memory()?)
    }

    pub fn open(path: &std::path::Path) -> StoreResult<Self> {
        Self::from_connection(Connection::open(path)?)
    }

    fn from_connection(connection: Connection) -> StoreResult<Self> {
        connection.execute_batch("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;")?;
        let store = Store { connection };
        store.migrate()?;
        Ok(store)
    }

    fn migrate(&self) -> StoreResult<()> {
        self.connection.execute_batch(
            r#"
            CREATE TABLE IF NOT EXISTS local_meta (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS local_account (
                singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
                user_id TEXT NOT NULL CHECK (length(user_id) BETWEEN 1 AND 64),
                email TEXT NOT NULL CHECK (length(email) BETWEEN 3 AND 320),
                nickname TEXT NOT NULL DEFAULT '' CHECK (length(nickname) <= 30),
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS task_lists (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                kind TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                color TEXT,
                icon TEXT,
                parent_id TEXT,
                layout TEXT NOT NULL DEFAULT 'list',
                sort_order REAL NOT NULL DEFAULT 0,
                version INTEGER NOT NULL CHECK (version >= 1),
                deleted_at TEXT
            );
            CREATE TABLE IF NOT EXISTS tasks (
                id TEXT PRIMARY KEY,
                list_id TEXT NOT NULL REFERENCES task_lists(id),
                title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 500),
                description TEXT NOT NULL DEFAULT '',
                status TEXT NOT NULL CHECK (status IN ('todo','in_progress','done','archived')),
                priority INTEGER NOT NULL CHECK (priority BETWEEN 0 AND 4),
                all_day INTEGER NOT NULL,
                time_zone TEXT NOT NULL,
                due_at TEXT,
                due_local_date TEXT,
                reminder_at TEXT,
                version INTEGER NOT NULL CHECK (version >= 1),
                updated_at TEXT NOT NULL,
                deleted_at TEXT,
                start_at TEXT
            );
            CREATE TABLE IF NOT EXISTS tags (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
                description TEXT NOT NULL DEFAULT '',
                color TEXT NOT NULL,
                version INTEGER NOT NULL CHECK (version >= 1),
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                deleted_at TEXT
            );
            CREATE TABLE IF NOT EXISTS task_tags (
                task_id TEXT NOT NULL,
                tag_id TEXT NOT NULL,
                PRIMARY KEY (task_id, tag_id)
            );
            CREATE INDEX IF NOT EXISTS idx_task_tags_tag ON task_tags(tag_id);
            CREATE TABLE IF NOT EXISTS task_steps (
                id TEXT PRIMARY KEY,
                task_id TEXT NOT NULL,
                title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 500),
                is_done INTEGER NOT NULL DEFAULT 0,
                position REAL NOT NULL DEFAULT 0,
                estimate_minutes INTEGER,
                reminder_at TEXT,
                version INTEGER NOT NULL CHECK (version >= 1),
                updated_at TEXT NOT NULL,
                deleted_at TEXT
            );
            CREATE INDEX IF NOT EXISTS idx_task_steps_task
                ON task_steps(task_id, position);
            CREATE TABLE IF NOT EXISTS outbox (
                mutation_id TEXT PRIMARY KEY,
                entity_type TEXT NOT NULL,
                entity_id TEXT NOT NULL,
                operation TEXT NOT NULL CHECK (operation IN ('upsert','delete')),
                payload TEXT NOT NULL,
                request_hash TEXT NOT NULL,
                base_version INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                attempts INTEGER NOT NULL DEFAULT 0,
                last_error TEXT
            );
            CREATE TABLE IF NOT EXISTS habits (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
                schedule_type TEXT NOT NULL CHECK (schedule_type IN ('daily','weekly','weekdays')),
                weekdays TEXT,
                target_quantity INTEGER NOT NULL CHECK (target_quantity BETWEEN 1 AND 1000),
                unit TEXT NOT NULL DEFAULT 'count',
                time_zone TEXT NOT NULL,
                paused_at TEXT,
                version INTEGER NOT NULL CHECK (version >= 1),
                updated_at TEXT NOT NULL,
                deleted_at TEXT,
                icon TEXT NOT NULL DEFAULT '😊',
                goal_type TEXT NOT NULL DEFAULT 'once',
                start_date TEXT NOT NULL DEFAULT '',
                duration_days INTEGER,
                reminder_time TEXT,
                auto_log INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL DEFAULT ''
            );
            CREATE TABLE IF NOT EXISTS habit_logs (
                id TEXT PRIMARY KEY,
                habit_id TEXT NOT NULL,
                log_date TEXT NOT NULL,
                quantity INTEGER NOT NULL CHECK (quantity BETWEEN 0 AND 1000),
                status TEXT NOT NULL CHECK (status IN ('done','skipped')),
                version INTEGER NOT NULL CHECK (version >= 1),
                updated_at TEXT NOT NULL,
                note TEXT NOT NULL DEFAULT '',
                mood INTEGER,
                UNIQUE (habit_id, log_date)
            );
            CREATE TABLE IF NOT EXISTS notes (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL DEFAULT '',
                content TEXT NOT NULL DEFAULT '',
                task_id TEXT,
                version INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                deleted_at TEXT,
                folder_id TEXT
            );
            CREATE TABLE IF NOT EXISTS note_folders (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
                parent_id TEXT,
                sort_order INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS sync_conflicts (
                mutation_id TEXT PRIMARY KEY,
                entity_type TEXT NOT NULL,
                entity_id TEXT NOT NULL,
                server_entity TEXT NOT NULL,
                server_version INTEGER NOT NULL,
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS sync_state (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            "#,
        )?;
        let has_base_version: i64 = self.connection.query_row(
            "SELECT count(*) FROM pragma_table_info('outbox') WHERE name = 'base_version'",
            [],
            |row| row.get(0),
        )?;
        if has_base_version == 0 {
            self.connection.execute_batch(
                "ALTER TABLE outbox ADD COLUMN base_version INTEGER NOT NULL DEFAULT 0;",
            )?;
        }
        for (column, definition) in [
            ("description", "TEXT NOT NULL DEFAULT ''"),
            ("color", "TEXT"),
            ("icon", "TEXT"),
            ("parent_id", "TEXT"),
            ("layout", "TEXT NOT NULL DEFAULT 'list'"),
            ("sort_order", "REAL NOT NULL DEFAULT 0"),
        ] {
            let exists: i64 = self.connection.query_row(
                "SELECT count(*) FROM pragma_table_info('task_lists') WHERE name = ?1",
                params![column],
                |row| row.get(0),
            )?;
            if exists == 0 {
                self.connection
                    .execute_batch(&format!("ALTER TABLE task_lists ADD COLUMN {column} {definition};"))?;
            }
        }
        let has_task_reminder: i64 = self.connection.query_row(
            "SELECT count(*) FROM pragma_table_info('tasks') WHERE name = 'reminder_at'",
            [],
            |row| row.get(0),
        )?;
        if has_task_reminder == 0 {
            self.connection
                .execute_batch("ALTER TABLE tasks ADD COLUMN reminder_at TEXT;")?;
        }
        let task_schema: Option<String> = self
            .connection
            .query_row(
                "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'tasks'",
                [],
                |row| row.get(0),
            )
            .optional()?;
        if task_schema
            .as_deref()
            .is_some_and(|sql| sql.contains("BETWEEN 0 AND 3"))
        {
            self.connection.execute_batch("PRAGMA foreign_keys = OFF;")?;
            let rebuild = self.connection.execute_batch(
                r#"
                BEGIN IMMEDIATE;
                ALTER TABLE tasks RENAME TO tasks_priority_legacy;
                CREATE TABLE tasks (
                    id TEXT PRIMARY KEY,
                    list_id TEXT NOT NULL REFERENCES task_lists(id),
                    title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 500),
                    description TEXT NOT NULL DEFAULT '',
                    status TEXT NOT NULL CHECK (status IN ('todo','in_progress','done','archived')),
                    priority INTEGER NOT NULL CHECK (priority BETWEEN 0 AND 4),
                    all_day INTEGER NOT NULL,
                    time_zone TEXT NOT NULL,
                    due_at TEXT,
                    due_local_date TEXT,
                    reminder_at TEXT,
                    version INTEGER NOT NULL CHECK (version >= 1),
                    updated_at TEXT NOT NULL,
                    deleted_at TEXT
                );
                INSERT INTO tasks (id, list_id, title, description, status, priority, all_day,
                    time_zone, due_at, due_local_date, reminder_at, version, updated_at, deleted_at)
                SELECT id, list_id, title, description, status, priority, all_day,
                    time_zone, due_at, due_local_date, reminder_at, version, updated_at, deleted_at
                FROM tasks_priority_legacy;
                DROP TABLE tasks_priority_legacy;
                COMMIT;
                "#,
            );
            if rebuild.is_err() {
                let _ = self.connection.execute_batch("ROLLBACK;");
            }
            self.connection.execute_batch("PRAGMA foreign_keys = ON;")?;
            rebuild?;
        }
        let has_task_start: i64 = self.connection.query_row(
            "SELECT count(*) FROM pragma_table_info('tasks') WHERE name = 'start_at'",
            [],
            |row| row.get(0),
        )?;
        if has_task_start == 0 {
            self.connection
                .execute_batch("ALTER TABLE tasks ADD COLUMN start_at TEXT;")?;
        }
        let has_step_reminder: i64 = self.connection.query_row(
            "SELECT count(*) FROM pragma_table_info('task_steps') WHERE name = 'reminder_at'",
            [],
            |row| row.get(0),
        )?;
        if has_step_reminder == 0 {
            self.connection
                .execute_batch("ALTER TABLE task_steps ADD COLUMN reminder_at TEXT;")?;
        }
        for (column, definition) in [
            ("icon", "TEXT NOT NULL DEFAULT '😊'"),
            ("goal_type", "TEXT NOT NULL DEFAULT 'once'"),
            ("start_date", "TEXT NOT NULL DEFAULT ''"),
            ("duration_days", "INTEGER"),
            ("reminder_time", "TEXT"),
            ("auto_log", "INTEGER NOT NULL DEFAULT 1"),
            ("created_at", "TEXT NOT NULL DEFAULT ''"),
        ] {
            let exists: i64 = self.connection.query_row(
                "SELECT count(*) FROM pragma_table_info('habits') WHERE name = ?1",
                params![column],
                |row| row.get(0),
            )?;
            if exists == 0 {
                self.connection
                    .execute_batch(&format!("ALTER TABLE habits ADD COLUMN {column} {definition};"))?;
                if column == "goal_type" {
                    // Old rows tracked a quantity goal only when the target exceeded 1.
                    self.connection.execute_batch(
                        "UPDATE habits SET goal_type = CASE WHEN target_quantity > 1
                            THEN 'quantity' ELSE 'once' END;",
                    )?;
                }
            }
        }
        for (column, definition) in [
            ("note", "TEXT NOT NULL DEFAULT ''"),
            ("mood", "INTEGER"),
        ] {
            let exists: i64 = self.connection.query_row(
                "SELECT count(*) FROM pragma_table_info('habit_logs') WHERE name = ?1",
                params![column],
                |row| row.get(0),
            )?;
            if exists == 0 {
                self.connection.execute_batch(&format!(
                    "ALTER TABLE habit_logs ADD COLUMN {column} {definition};"
                ))?;
            }
        }
        self.connection.execute_batch(
            "UPDATE habits SET start_date = substr(updated_at, 1, 10) WHERE start_date = '';
             UPDATE habits SET created_at = updated_at WHERE created_at = '';",
        )?;
        let has_note_folder: i64 = self.connection.query_row(
            "SELECT count(*) FROM pragma_table_info('notes') WHERE name = 'folder_id'",
            [],
            |row| row.get(0),
        )?;
        if has_note_folder == 0 {
            self.connection
                .execute_batch("ALTER TABLE notes ADD COLUMN folder_id TEXT;")?;
        }
        crate::reminder::db::ensure_schema(&self.connection)?;
        Ok(())
    }

    /// Returns the single local account binding, if this database has ever been bound.
    pub fn account_binding(&self) -> StoreResult<Option<AccountBinding>> {
        Ok(self
            .connection
            .query_row(
                "SELECT user_id, email, nickname, updated_at FROM local_account WHERE singleton = 1",
                [],
                |row| {
                    Ok(AccountBinding {
                        user_id: row.get(0)?,
                        email: row.get(1)?,
                        nickname: row.get(2)?,
                        updated_at: row.get(3)?,
                    })
                },
            )
            .optional()?)
    }

    /// Binds the local database to an account, or refreshes profile fields for the same account.
    /// A different user id is rejected so local data is never silently mixed across accounts.
    pub fn bind_account(&mut self, binding: &AccountBinding) -> StoreResult<()> {
        if binding.user_id.is_empty()
            || binding.user_id.len() > 64
            || binding.email.len() < 3
            || binding.email.len() > 320
            || binding.nickname.chars().count() > 30
            || binding.updated_at.is_empty()
        {
            return Err(StoreError::Validation("invalid account binding"));
        }
        if let Some(existing) = self.account_binding()?
            && existing.user_id != binding.user_id
        {
            return Err(StoreError::AccountConflict);
        }
        self.connection.execute(
            "INSERT INTO local_account(singleton, user_id, email, nickname, updated_at)
             VALUES (1, ?1, ?2, ?3, ?4)
             ON CONFLICT(singleton) DO UPDATE SET
                email = excluded.email,
                nickname = excluded.nickname,
                updated_at = excluded.updated_at
             WHERE local_account.user_id = excluded.user_id",
            params![
                binding.user_id,
                binding.email,
                binding.nickname,
                binding.updated_at
            ],
        )?;
        Ok(())
    }

    /// Adds a list row (local-only helper used by tests and the inbox bootstrap).
    pub fn upsert_list(&self, id: &str, name: &str, kind: &str, version: i64) -> StoreResult<()> {
        self.connection.execute(
            "INSERT INTO task_lists(id, name, kind, version) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(id) DO UPDATE SET name = excluded.name, kind = excluded.kind,
                version = excluded.version, deleted_at = NULL",
            params![id, name, kind, version],
        )?;
        Ok(())
    }

    /// Creates a custom project list locally and queues its sync mutation in one transaction.
    /// The inbox is bootstrapped separately and is never created through this path.
    pub fn create_project_list(
        &mut self,
        list: &NewProjectList,
        mutation_id: &str,
        now: &str,
    ) -> StoreResult<bool> {
        list.validate()?;
        if mutation_id.is_empty() || now.is_empty() {
            return Err(StoreError::Validation("mutation_id and now are required"));
        }
        if mutation_exists(&self.connection, mutation_id)? {
            return Ok(false);
        }
        let name = list.name.trim().to_string();
        let description = list.description.trim().to_string();
        let color = list
            .color
            .as_ref()
            .map(|value| value.trim().to_string())
            .filter(|value| !value.is_empty());
        let icon = list
            .icon
            .as_ref()
            .map(|value| value.trim().to_string())
            .filter(|value| !value.is_empty());
        let parent_id = list
            .parent_id
            .as_ref()
            .map(|value| value.trim().to_string())
            .filter(|value| !value.is_empty());
        if let Some(parent) = &parent_id {
            if parent == &list.id {
                return Err(StoreError::Validation("project list cannot parent itself"));
            }
            let parent_row: Option<(String, Option<String>)> = self
                .connection
                .query_row(
                    "SELECT kind, parent_id FROM task_lists
                     WHERE id = ?1 AND deleted_at IS NULL",
                    params![parent],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )
                .optional()?;
            match parent_row {
                Some((kind, parent_parent)) if kind == "custom" && parent_parent.is_none() => {}
                _ => return Err(StoreError::Validation("invalid project list parent")),
            }
        }
        let transaction = self.connection.transaction()?;
        transaction.execute(
            "INSERT INTO task_lists(id, name, kind, description, color, icon, parent_id, layout, sort_order, version)
             VALUES (?1, ?2, 'custom', ?3, ?4, ?5, ?6, ?7, ?8, 1)",
            params![
                list.id,
                name,
                description,
                color,
                icon,
                parent_id,
                list.layout,
                list.sort_order
            ],
        )?;
        let payload = serde_json::json!({
            "name": name,
            "description": description,
            "color": color,
            "icon": icon,
            "parent_id": parent_id,
            "layout": list.layout,
            "sort_order": list.sort_order
        })
        .to_string();
        insert_outbox(
            &transaction,
            OutboxWrite {
                mutation_id,
                entity_type: "list",
                entity_id: &list.id,
                operation: "upsert",
                base_version: 0,
                payload: &payload,
                now,
            },
        )?;
        transaction.commit()?;
        Ok(true)
    }

    /// Updates a project list's editable fields and queues a versioned list mutation.
    pub fn update_project_list(
        &mut self,
        list: &NewProjectList,
        expected_version: i64,
        mutation_id: &str,
        now: &str,
    ) -> StoreResult<bool> {
        list.validate()?;
        if mutation_id.is_empty() || now.is_empty() || expected_version < 1 {
            return Err(StoreError::Validation("mutation_id, now and expected_version are required"));
        }
        if mutation_exists(&self.connection, mutation_id)? {
            return Ok(false);
        }
        let name = list.name.trim().to_string();
        let description = list.description.trim().to_string();
        let color = list
            .color
            .as_ref()
            .map(|value| value.trim().to_string())
            .filter(|value| !value.is_empty());
        let icon = list
            .icon
            .as_ref()
            .map(|value| value.trim().to_string())
            .filter(|value| !value.is_empty());
        let parent_id = list
            .parent_id
            .as_ref()
            .map(|value| value.trim().to_string())
            .filter(|value| !value.is_empty());
        let current: Option<(String, i64, Option<String>)> = self
            .connection
            .query_row(
                "SELECT kind, version, deleted_at FROM task_lists WHERE id = ?1",
                params![list.id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .optional()?;
        let Some((kind, version, deleted_at)) = current else {
            return Err(StoreError::Validation("project list not found"));
        };
        if deleted_at.is_some() || kind != "custom" {
            return Err(StoreError::Validation("project list is not editable"));
        }
        if version != expected_version {
            return Err(StoreError::Conflict { server_version: version });
        }
        if let Some(parent) = &parent_id {
            if parent == &list.id {
                return Err(StoreError::Validation("project list cannot parent itself"));
            }
            let parent_row: Option<(String, Option<String>)> = self
                .connection
                .query_row(
                    "SELECT kind, parent_id FROM task_lists
                     WHERE id = ?1 AND deleted_at IS NULL",
                    params![parent],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )
                .optional()?;
            match parent_row {
                Some((parent_kind, parent_parent)) if parent_kind == "custom" && parent_parent.is_none() => {}
                _ => return Err(StoreError::Validation("invalid project list parent")),
            }
            let children: i64 = self.connection.query_row(
                "SELECT count(*) FROM task_lists WHERE parent_id = ?1 AND deleted_at IS NULL",
                params![list.id],
                |row| row.get(0),
            )?;
            if children > 0 {
                return Err(StoreError::Validation("LIST_HAS_CHILDREN"));
            }
        }
        let new_version = version + 1;
        let transaction = self.connection.transaction()?;
        transaction.execute(
            "UPDATE task_lists SET name = ?2, description = ?3, color = ?4, icon = ?5,
                parent_id = ?6, layout = ?7, sort_order = ?8, version = ?9
             WHERE id = ?1",
            params![
                list.id,
                name,
                description,
                color,
                icon,
                parent_id,
                list.layout,
                list.sort_order,
                new_version
            ],
        )?;
        let payload = serde_json::json!({
            "name": name,
            "description": description,
            "color": color,
            "icon": icon,
            "parent_id": parent_id,
            "layout": list.layout,
            "sort_order": list.sort_order
        })
        .to_string();
        insert_outbox(
            &transaction,
            OutboxWrite {
                mutation_id,
                entity_type: "list",
                entity_id: &list.id,
                operation: "upsert",
                base_version: version,
                payload: &payload,
                now,
            },
        )?;
        transaction.commit()?;
        Ok(true)
    }

    /// Deletes an empty project list (soft delete) and queues its tombstone.
    pub fn delete_project_list(
        &mut self,
        id: &str,
        expected_version: i64,
        mutation_id: &str,
        now: &str,
    ) -> StoreResult<bool> {
        if id.is_empty() || mutation_id.is_empty() || now.is_empty() || expected_version < 1 {
            return Err(StoreError::Validation("id, mutation_id, now and expected_version are required"));
        }
        if mutation_exists(&self.connection, mutation_id)? {
            return Ok(false);
        }
        let current: Option<(String, i64, Option<String>)> = self
            .connection
            .query_row(
                "SELECT kind, version, deleted_at FROM task_lists WHERE id = ?1",
                params![id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .optional()?;
        let Some((kind, version, deleted_at)) = current else {
            return Err(StoreError::Validation("project list not found"));
        };
        if deleted_at.is_some() {
            return Err(StoreError::Validation("LIST_NOT_FOUND"));
        }
        if kind == "inbox" || kind != "custom" {
            return Err(StoreError::Validation("LIST_INBOX_PROTECTED"));
        }
        if version != expected_version {
            return Err(StoreError::Conflict { server_version: version });
        }
        let tasks: i64 = self.connection.query_row(
            "SELECT count(*) FROM tasks WHERE list_id = ?1 AND deleted_at IS NULL",
            params![id],
            |row| row.get(0),
        )?;
        if tasks > 0 {
            return Err(StoreError::Validation("LIST_NOT_EMPTY"));
        }
        let children: i64 = self.connection.query_row(
            "SELECT count(*) FROM task_lists WHERE parent_id = ?1 AND deleted_at IS NULL",
            params![id],
            |row| row.get(0),
        )?;
        if children > 0 {
            return Err(StoreError::Validation("LIST_HAS_CHILDREN"));
        }
        let new_version = version + 1;
        let transaction = self.connection.transaction()?;
        transaction.execute(
            "UPDATE task_lists SET deleted_at = ?2, version = ?3 WHERE id = ?1",
            params![id, now, new_version],
        )?;
        let payload = serde_json::json!({
            "id": id,
            "deleted_at": now,
            "version": new_version
        })
        .to_string();
        insert_outbox(
            &transaction,
            OutboxWrite {
                mutation_id,
                entity_type: "list",
                entity_id: id,
                operation: "delete",
                base_version: version,
                payload: &payload,
                now,
            },
        )?;
        transaction.commit()?;
        Ok(true)
    }

    /// Creates a task and its outbox row in one transaction. Replaying the same mutation id
    /// is idempotent and does not create a second row.
    pub fn create_task(
        &mut self,
        task: &NewTask,
        mutation_id: &str,
        now: &str,
    ) -> StoreResult<bool> {
        task.validate()?;
        if mutation_id.is_empty() || now.is_empty() {
            return Err(StoreError::Validation("mutation_id and now are required"));
        }
        let existing: Option<String> = self
            .connection
            .query_row(
                "SELECT mutation_id FROM outbox WHERE mutation_id = ?1",
                params![mutation_id],
                |row| row.get(0),
            )
            .optional()?;
        if existing.is_some() {
            return Ok(false);
        }
        let transaction = self.connection.transaction()?;
        insert_task(&transaction, task, now)?;
        let payload = serde_json::json!({
            "id": task.id,
            "list_id": task.list_id,
            "title": task.title,
            "time_zone": task.time_zone,
            "all_day": task.all_day,
            "due_at": task.due_at,
            "due_local_date": task.due_local_date,
            "status": "todo",
            "priority": task.priority,
            "version": 1
        })
        .to_string();
        insert_outbox(
            &transaction,
            OutboxWrite {
                mutation_id,
                entity_type: "task",
                entity_id: &task.id,
                operation: "upsert",
                base_version: 0,
                payload: &payload,
                now,
            },
        )?;
        transaction.commit()?;
        Ok(true)
    }

    /// Applies a local edit and its outbox row in one transaction; the expected version guards
    /// against concurrent local edits.
    pub fn update_task(
        &mut self,
        task_id: &str,
        patch: &TaskPatch,
        expected_version: i64,
        mutation_id: &str,
        now: &str,
    ) -> StoreResult<bool> {
        if mutation_id.is_empty() || now.is_empty() {
            return Err(StoreError::Validation("mutation_id and now are required"));
        }
        let existing: Option<String> = self
            .connection
            .query_row(
                "SELECT mutation_id FROM outbox WHERE mutation_id = ?1",
                params![mutation_id],
                |row| row.get(0),
            )
            .optional()?;
        if existing.is_some() {
            return Ok(false);
        }
        let transaction = self.connection.transaction()?;
        let (current_version, deleted): (i64, Option<String>) = transaction
            .query_row(
                "SELECT version, deleted_at FROM tasks WHERE id = ?1",
                params![task_id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?
            .ok_or(StoreError::Validation("task not found"))?;
        if deleted.is_some() {
            return Err(StoreError::Validation("task is deleted"));
        }
        if current_version != expected_version {
            return Err(StoreError::Conflict {
                server_version: current_version,
            });
        }
        if let Some(title) = &patch.title
            && (title.trim().is_empty() || title.chars().count() > 500)
        {
            return Err(StoreError::Validation("title must be 1..=500 characters"));
        }
        if let Some(description) = &patch.description
            && description.chars().count() > 20_000
        {
            return Err(StoreError::Validation("description must be at most 20000 characters"));
        }
        if let Some(status) = &patch.status
            && !matches!(
                status.as_str(),
                "todo" | "in_progress" | "done" | "archived"
            )
        {
            return Err(StoreError::Validation("unknown status"));
        }
        if let Some(priority) = patch.priority
            && !(0..=4).contains(&priority)
        {
            return Err(StoreError::Validation("priority must be 0..=4"));
        }
        if let Some(list_id) = &patch.list_id {
            let exists: i64 = transaction.query_row(
                "SELECT count(*) FROM task_lists WHERE id = ?1 AND deleted_at IS NULL",
                params![list_id],
                |row| row.get(0),
            )?;
            if exists == 0 {
                return Err(StoreError::Validation("unknown list"));
            }
        }
        if let Some(due) = patch.due_local_date.as_ref().and_then(|value| value.as_ref()) {
            let valid = due.len() == 10
                && due.as_bytes().get(4) == Some(&b'-')
                && due.as_bytes().get(7) == Some(&b'-');
            if !valid {
                return Err(StoreError::Validation("due local date must be yyyy-mm-dd"));
            }
        }
        let next_version = current_version + 1;
        let range_mode = patch.due_at.is_some();
        let date_patch = patch.due_local_date.is_some();
        if range_mode && patch.due_local_date.as_ref().is_some_and(|value| value.is_some()) {
            return Err(StoreError::Validation(
                "date and time range cannot be set together",
            ));
        }
        let date_mode = date_patch && !range_mode;
        let due_local_date = patch
            .due_local_date
            .as_ref()
            .and_then(|value| value.as_deref());
        let start_at = patch
            .start_at
            .as_ref()
            .and_then(|value| value.as_deref());
        let due_at = patch
            .due_at
            .as_ref()
            .and_then(|value| value.as_deref());
        let date_all_day = patch.all_day.unwrap_or(due_local_date.is_some());
        let clear_reminder = patch.reminder_at.as_ref().is_some_and(|value| value.is_none());
        let reminder_at = patch
            .reminder_at
            .as_ref()
            .and_then(|value| value.as_deref());
        transaction.execute(
            "UPDATE tasks SET title = COALESCE(?2, title), status = COALESCE(?3, status),
                priority = COALESCE(?4, priority), list_id = COALESCE(?5, list_id),
                all_day = CASE WHEN ?12 = 1 THEN ?13 WHEN ?14 = 1 THEN 0
                    ELSE COALESCE(?6, all_day) END,
                start_at = CASE WHEN ?12 = 1 THEN NULL WHEN ?14 = 1 THEN ?15
                    ELSE start_at END,
                due_at = CASE WHEN ?12 = 1 THEN NULL WHEN ?14 = 1 THEN ?16
                    ELSE due_at END,
                due_local_date = CASE WHEN ?14 = 1 THEN NULL WHEN ?12 = 1 THEN ?17
                    ELSE due_local_date END,
                reminder_at = CASE WHEN ?10 = 1 THEN NULL ELSE COALESCE(?9, reminder_at) END,
                description = COALESCE(?11, description),
                version = ?7, updated_at = ?8
             WHERE id = ?1",
            params![
                task_id,
                patch.title,
                patch.status,
                patch.priority,
                patch.list_id,
                patch.all_day,
                next_version,
                now,
                reminder_at,
                clear_reminder,
                patch.description,
                date_mode,
                date_all_day,
                range_mode,
                start_at,
                due_at,
                due_local_date
            ],
        )?;
        let stored =
            load_task(&transaction, task_id)?.ok_or(StoreError::Validation("task disappeared"))?;
        let payload =
            serde_json::to_string(&stored).map_err(|_| StoreError::Validation("payload"))?;
        insert_outbox(
            &transaction,
            OutboxWrite {
                mutation_id,
                entity_type: "task",
                entity_id: task_id,
                operation: "upsert",
                base_version: expected_version,
                payload: &payload,
                now,
            },
        )?;
        transaction.commit()?;
        Ok(true)
    }

    /// Soft-deletes a task and queues a tombstone mutation.
    pub fn delete_task(
        &mut self,
        task_id: &str,
        expected_version: i64,
        mutation_id: &str,
        now: &str,
    ) -> StoreResult<bool> {
        if mutation_id.is_empty() || now.is_empty() {
            return Err(StoreError::Validation("mutation_id and now are required"));
        }
        if self.mutation_exists(mutation_id)? {
            return Ok(false);
        }
        let transaction = self.connection.transaction()?;
        let (version, deleted): (i64, Option<String>) = transaction
            .query_row(
                "SELECT version, deleted_at FROM tasks WHERE id = ?1",
                params![task_id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?
            .ok_or(StoreError::Validation("task not found"))?;
        if deleted.is_some() {
            return Err(StoreError::Validation("task is deleted"));
        }
        if version != expected_version {
            return Err(StoreError::Conflict {
                server_version: version,
            });
        }
        let next_version = version + 1;
        transaction.execute(
            "UPDATE tasks SET deleted_at = ?1, version = ?2, updated_at = ?1 WHERE id = ?3",
            params![now, next_version, task_id],
        )?;
        insert_outbox(
            &transaction,
            OutboxWrite {
                mutation_id,
                entity_type: "task",
                entity_id: task_id,
                operation: "delete",
                base_version: version,
                payload: "{}",
                now,
            },
        )?;
        transaction.commit()?;
        Ok(true)
    }

    pub fn tasks_for_list(&self, list_id: &str) -> StoreResult<Vec<StoredTask>> {
        let mut statement = self.connection.prepare(
            "SELECT id, list_id, title, description, status, priority, all_day, time_zone,
                due_at, due_local_date, reminder_at, version, updated_at, deleted_at,
                start_at
             FROM tasks WHERE list_id = ?1 AND deleted_at IS NULL ORDER BY priority DESC, id",
        )?;
        let rows = statement.query_map(params![list_id], map_task)?;
        let mut tasks = Vec::new();
        for row in rows {
            tasks.push(row?);
        }
        Ok(tasks)
    }

    pub fn tasks_all(&self) -> StoreResult<Vec<StoredTask>> {
        let mut statement = self.connection.prepare(
            "SELECT id, list_id, title, description, status, priority, all_day, time_zone,
                due_at, due_local_date, reminder_at, version, updated_at, deleted_at,
                start_at
             FROM tasks WHERE deleted_at IS NULL ORDER BY priority DESC, id",
        )?;
        let rows = statement.query_map([], map_task)?;
        let mut tasks = Vec::new();
        for row in rows {
            tasks.push(row?);
        }
        Ok(tasks)
    }

    pub fn task_by_id(&self, id: &str) -> StoreResult<Option<StoredTask>> {
        Ok(self
            .connection
            .query_row(
                "SELECT id, list_id, title, description, status, priority, all_day, time_zone,
                    due_at, due_local_date, reminder_at, version, updated_at, deleted_at,
                    start_at
                 FROM tasks WHERE id = ?1",
                params![id],
                map_task,
            )
            .optional()?)
    }

    pub fn task_lists(&self) -> StoreResult<Vec<StoredList>> {
        let mut statement = self.connection.prepare(
            "SELECT id, name, kind, version, description, color, icon, parent_id, layout, sort_order
             FROM task_lists WHERE deleted_at IS NULL ORDER BY sort_order, name, id",
        )?;
        let rows = statement.query_map([], |row| {
            Ok(StoredList {
                id: row.get(0)?,
                name: row.get(1)?,
                kind: row.get(2)?,
                version: row.get(3)?,
                description: row.get(4)?,
                color: row.get(5)?,
                icon: row.get(6)?,
                parent_id: row.get(7)?,
                layout: row.get(8)?,
                sort_order: row.get(9)?,
            })
        })?;
        let mut lists = Vec::new();
        for row in rows {
            lists.push(row?);
        }
        Ok(lists)
    }

    /// Creates a note and its outbox row atomically; replaying a mutation id is idempotent.
    pub fn create_note(
        &mut self,
        note: &NewNote,
        mutation_id: &str,
        now: &str,
    ) -> StoreResult<bool> {
        validate_note(&note.title, &note.content)?;
        if mutation_id.is_empty() || now.is_empty() {
            return Err(StoreError::Validation("mutation_id and now are required"));
        }
        if self.mutation_exists(mutation_id)? {
            return Ok(false);
        }
        let transaction = self.connection.transaction()?;
        if let Some(folder_id) = note.folder_id.as_deref() {
            ensure_note_folder_exists(&transaction, folder_id)?;
        }
        transaction.execute(
            "INSERT INTO notes(id, title, content, task_id, version, created_at, updated_at,
                folder_id)
             VALUES (?1, ?2, ?3, ?4, 1, ?5, ?5, ?6)",
            params![
                note.id,
                note.title.trim(),
                note.content,
                note.task_id,
                now,
                note.folder_id
            ],
        )?;
        let payload = serde_json::json!({
            "title": note.title.trim(),
            "content": note.content,
            "task_id": note.task_id,
        })
        .to_string();
        insert_outbox(
            &transaction,
            OutboxWrite {
                mutation_id,
                entity_type: "note",
                entity_id: &note.id,
                operation: "upsert",
                base_version: 0,
                payload: &payload,
                now,
            },
        )?;
        transaction.commit()?;
        Ok(true)
    }

    /// Applies a local note edit and outbox row with an expected-version guard.
    pub fn update_note(
        &mut self,
        note_id: &str,
        patch: &NotePatch,
        expected_version: i64,
        mutation_id: &str,
        now: &str,
    ) -> StoreResult<bool> {
        if mutation_id.is_empty() || now.is_empty() {
            return Err(StoreError::Validation("mutation_id and now are required"));
        }
        if self.mutation_exists(mutation_id)? {
            return Ok(false);
        }
        let transaction = self.connection.transaction()?;
        let (title, content, task_id, version, deleted): (
            String,
            String,
            Option<String>,
            i64,
            Option<String>,
        ) = transaction
            .query_row(
                "SELECT title, content, task_id, version, deleted_at FROM notes WHERE id = ?1",
                params![note_id],
                |row| {
                    Ok((
                        row.get(0)?,
                        row.get(1)?,
                        row.get(2)?,
                        row.get(3)?,
                        row.get(4)?,
                    ))
                },
            )
            .optional()?
            .ok_or(StoreError::Validation("note not found"))?;
        if deleted.is_some() {
            return Err(StoreError::Validation("note is deleted"));
        }
        if version != expected_version {
            return Err(StoreError::Conflict {
                server_version: version,
            });
        }
        let title = patch.title.clone().unwrap_or(title);
        let content = patch.content.clone().unwrap_or(content);
        validate_note(&title, &content)?;
        let new_version = version + 1;
        transaction.execute(
            "UPDATE notes SET title = ?1, content = ?2, version = ?3, updated_at = ?4
             WHERE id = ?5",
            params![title.trim(), content, new_version, now, note_id],
        )?;
        let payload = serde_json::json!({
            "title": title.trim(),
            "content": content,
            "task_id": task_id,
        })
        .to_string();
        insert_outbox(
            &transaction,
            OutboxWrite {
                mutation_id,
                entity_type: "note",
                entity_id: note_id,
                operation: "upsert",
                base_version: version,
                payload: &payload,
                now,
            },
        )?;
        transaction.commit()?;
        Ok(true)
    }

    /// Soft-deletes a note and queues a tombstone mutation.
    pub fn delete_note(
        &mut self,
        note_id: &str,
        expected_version: i64,
        mutation_id: &str,
        now: &str,
    ) -> StoreResult<bool> {
        if mutation_id.is_empty() || now.is_empty() {
            return Err(StoreError::Validation("mutation_id and now are required"));
        }
        if self.mutation_exists(mutation_id)? {
            return Ok(false);
        }
        let transaction = self.connection.transaction()?;
        let (version, deleted): (i64, Option<String>) = transaction
            .query_row(
                "SELECT version, deleted_at FROM notes WHERE id = ?1",
                params![note_id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?
            .ok_or(StoreError::Validation("note not found"))?;
        if deleted.is_some() {
            return Err(StoreError::Validation("note is deleted"));
        }
        if version != expected_version {
            return Err(StoreError::Conflict {
                server_version: version,
            });
        }
        let new_version = version + 1;
        transaction.execute(
            "UPDATE notes SET deleted_at = ?1, version = ?2, updated_at = ?1 WHERE id = ?3",
            params![now, new_version, note_id],
        )?;
        insert_outbox(
            &transaction,
            OutboxWrite {
                mutation_id,
                entity_type: "note",
                entity_id: note_id,
                operation: "delete",
                base_version: version,
                payload: "{}",
                now,
            },
        )?;
        transaction.commit()?;
        Ok(true)
    }


    /// Lists soft-deleted notes in the trash, newest deleted first.
    pub fn trashed_notes(&self) -> StoreResult<Vec<StoredNote>> {
        let mut statement = self.connection.prepare(
            "SELECT id, title, content, task_id, version, created_at, updated_at, deleted_at,
                folder_id
             FROM notes WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC, id",
        )?;
        let rows = statement.query_map([], map_note)?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(StoreError::from)
    }

    /// Restores a soft-deleted note. When its delete mutation is still pending in the outbox,
    /// the delete is cancelled and the local version rolls back; otherwise an upsert mutation
    /// is queued so the server can restore the soft-deleted row.
    pub fn restore_note(
        &mut self,
        note_id: &str,
        mutation_id: &str,
        now: &str,
    ) -> StoreResult<bool> {
        if mutation_id.is_empty() || now.is_empty() {
            return Err(StoreError::Validation("mutation_id and now are required"));
        }
        if self.mutation_exists(mutation_id)? {
            return Ok(false);
        }
        let transaction = self.connection.transaction()?;
        let row: Option<(String, String, Option<String>, i64, Option<String>, Option<String>)> =
            transaction
                .query_row(
                    "SELECT title, content, task_id, version, deleted_at, folder_id
                     FROM notes WHERE id = ?1",
                    params![note_id],
                    |row| {
                        Ok((
                            row.get(0)?,
                            row.get(1)?,
                            row.get(2)?,
                            row.get(3)?,
                            row.get(4)?,
                            row.get(5)?,
                        ))
                    },
                )
                .optional()?;
        let Some((title, content, task_id, version, deleted_at, folder_id)) = row else {
            return Err(StoreError::Validation("note not found"));
        };
        if deleted_at.is_none() {
            return Err(StoreError::Validation("note is not deleted"));
        }
        let folder_id = match folder_id {
            Some(folder_id) => {
                let exists: i64 = transaction.query_row(
                    "SELECT count(*) FROM note_folders WHERE id = ?1",
                    params![folder_id],
                    |row| row.get(0),
                )?;
                (exists > 0).then_some(folder_id)
            }
            None => None,
        };
        let pending_delete: Option<String> = transaction
            .query_row(
                "SELECT mutation_id FROM outbox
                 WHERE entity_type = 'note' AND entity_id = ?1 AND operation = 'delete'
                 ORDER BY created_at DESC, mutation_id DESC LIMIT 1",
                params![note_id],
                |row| row.get(0),
            )
            .optional()?;
        if let Some(delete_mutation) = pending_delete {
            transaction.execute(
                "DELETE FROM outbox WHERE mutation_id = ?1",
                params![delete_mutation],
            )?;
            let restored_version = (version - 1).max(1);
            transaction.execute(
                "UPDATE notes SET deleted_at = NULL, version = ?1, updated_at = ?2,
                    folder_id = ?3 WHERE id = ?4",
                params![restored_version, now, folder_id, note_id],
            )?;
            transaction.commit()?;
            return Ok(true);
        }
        let new_version = version + 1;
        transaction.execute(
            "UPDATE notes SET deleted_at = NULL, version = ?1, updated_at = ?2,
                folder_id = ?3 WHERE id = ?4",
            params![new_version, now, folder_id, note_id],
        )?;
        let payload = serde_json::json!({
            "title": title.trim(),
            "content": content,
            "task_id": task_id,
        })
        .to_string();
        insert_outbox(
            &transaction,
            OutboxWrite {
                mutation_id,
                entity_type: "note",
                entity_id: note_id,
                operation: "upsert",
                base_version: version,
                payload: &payload,
                now,
            },
        )?;
        transaction.commit()?;
        Ok(true)
    }

    /// Permanently removes a trashed note from local storage. Any queued delete tombstone
    /// stays in the outbox so the soft delete still reaches the server.
    pub fn purge_note(&mut self, note_id: &str, expected_version: i64) -> StoreResult<bool> {
        let transaction = self.connection.transaction()?;
        let (version, deleted_at): (i64, Option<String>) = transaction
            .query_row(
                "SELECT version, deleted_at FROM notes WHERE id = ?1",
                params![note_id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?
            .ok_or(StoreError::Validation("note not found"))?;
        if deleted_at.is_none() {
            return Err(StoreError::Validation("note is not deleted"));
        }
        if version != expected_version {
            return Err(StoreError::Conflict {
                server_version: version,
            });
        }
        transaction.execute("DELETE FROM notes WHERE id = ?1", params![note_id])?;
        transaction.commit()?;
        Ok(true)
    }

    /// Permanently removes every trashed note from local storage.
    pub fn purge_trashed_notes(&mut self) -> StoreResult<usize> {
        let removed = self
            .connection
            .execute("DELETE FROM notes WHERE deleted_at IS NOT NULL", [])?;
        Ok(removed)
    }

    /// Case-insensitive substring search over local note title/content.
    pub fn notes_matching(&self, query: &str) -> StoreResult<Vec<StoredNote>> {
        let needle = query.trim().to_lowercase();
        if needle.is_empty() {
            return self.notes();
        }
        let mut statement = self.connection.prepare(
            "SELECT id, title, content, task_id, version, created_at, updated_at, deleted_at,
                folder_id
             FROM notes
             WHERE deleted_at IS NULL
               AND (instr(lower(title), ?1) > 0 OR instr(lower(content), ?1) > 0)
             ORDER BY updated_at DESC, id",
        )?;
        let rows = statement.query_map(params![needle], map_note)?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(StoreError::from)
    }

    pub fn notes(&self) -> StoreResult<Vec<StoredNote>> {
        let mut statement = self.connection.prepare(
            "SELECT id, title, content, task_id, version, created_at, updated_at, deleted_at,
                folder_id
             FROM notes WHERE deleted_at IS NULL ORDER BY updated_at DESC, id",
        )?;
        let rows = statement.query_map([], map_note)?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(StoreError::from)
    }

    /// Lists local note directories ordered by creation order and name.
    pub fn note_folders(&self) -> StoreResult<Vec<StoredNoteFolder>> {
        let mut statement = self.connection.prepare(
            "SELECT id, name, parent_id, sort_order, created_at, updated_at
             FROM note_folders ORDER BY sort_order, name, id",
        )?;
        let rows = statement.query_map([], map_note_folder)?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(StoreError::from)
    }

    /// Creates a local-only note directory (never queued for sync).
    pub fn create_note_folder(
        &mut self,
        id: &str,
        name: &str,
        parent_id: Option<&str>,
        now: &str,
    ) -> StoreResult<StoredNoteFolder> {
        if id.is_empty() || now.is_empty() {
            return Err(StoreError::Validation("invalid note folder"));
        }
        let name = validate_note_folder_name(name)?;
        if let Some(parent) = parent_id {
            ensure_note_folder_exists(&self.connection, parent)?;
        }
        let exists: i64 = self.connection.query_row(
            "SELECT count(*) FROM note_folders WHERE id = ?1",
            params![id],
            |row| row.get(0),
        )?;
        if exists > 0 {
            return Err(StoreError::Validation("note folder exists"));
        }
        let sort_order: i64 = self.connection.query_row(
            "SELECT COALESCE(MAX(sort_order), 0) + 1 FROM note_folders
             WHERE (parent_id = ?1) OR (?1 IS NULL AND parent_id IS NULL)",
            params![parent_id],
            |row| row.get(0),
        )?;
        self.connection.execute(
            "INSERT INTO note_folders(id, name, parent_id, sort_order, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?5)",
            params![id, name, parent_id, sort_order, now],
        )?;
        self.connection
            .query_row(
                "SELECT id, name, parent_id, sort_order, created_at, updated_at
                 FROM note_folders WHERE id = ?1",
                params![id],
                map_note_folder,
            )
            .map_err(StoreError::from)
    }

    pub fn rename_note_folder(
        &mut self,
        id: &str,
        name: &str,
        now: &str,
    ) -> StoreResult<StoredNoteFolder> {
        if now.is_empty() {
            return Err(StoreError::Validation("invalid note folder"));
        }
        let name = validate_note_folder_name(name)?;
        let changed = self.connection.execute(
            "UPDATE note_folders SET name = ?1, updated_at = ?2 WHERE id = ?3",
            params![name, now, id],
        )?;
        if changed == 0 {
            return Err(StoreError::Validation("note folder not found"));
        }
        self.connection
            .query_row(
                "SELECT id, name, parent_id, sort_order, created_at, updated_at
                 FROM note_folders WHERE id = ?1",
                params![id],
                map_note_folder,
            )
            .map_err(StoreError::from)
    }

    /// Deletes a directory, moving its notes and child directories to its parent.
    pub fn delete_note_folder(&mut self, id: &str) -> StoreResult<bool> {
        let transaction = self.connection.transaction()?;
        let parent: Option<String> = transaction
            .query_row(
                "SELECT parent_id FROM note_folders WHERE id = ?1",
                params![id],
                |row| row.get(0),
            )
            .optional()?
            .ok_or(StoreError::Validation("note folder not found"))?;
        transaction.execute(
            "UPDATE note_folders SET parent_id = ?2 WHERE parent_id = ?1",
            params![id, parent],
        )?;
        transaction.execute(
            "UPDATE notes SET folder_id = ?2 WHERE folder_id = ?1",
            params![id, parent],
        )?;
        transaction.execute("DELETE FROM note_folders WHERE id = ?1", params![id])?;
        transaction.commit()?;
        Ok(true)
    }

    /// Assigns a note to a local directory (or the unfiled root) without touching sync state.
    pub fn set_note_folder(
        &mut self,
        note_id: &str,
        folder_id: Option<&str>,
    ) -> StoreResult<bool> {
        let deleted: Option<Option<String>> = self
            .connection
            .query_row(
                "SELECT deleted_at FROM notes WHERE id = ?1",
                params![note_id],
                |row| row.get(0),
            )
            .optional()?;
        let Some(deleted) = deleted else {
            return Err(StoreError::Validation("note not found"));
        };
        if deleted.is_some() {
            return Err(StoreError::Validation("note is deleted"));
        }
        if let Some(folder) = folder_id {
            ensure_note_folder_exists(&self.connection, folder)?;
        }
        self.connection.execute(
            "UPDATE notes SET folder_id = ?1 WHERE id = ?2",
            params![folder_id, note_id],
        )?;
        Ok(true)
    }

    /// Creates a task step locally and queues its push mutation in the same transaction.
    pub fn create_step(
        &mut self,
        step: &NewStep,
        mutation_id: &str,
        now: &str,
    ) -> StoreResult<bool> {
        if step.id.is_empty() || step.task_id.is_empty() || mutation_id.is_empty() || now.is_empty() {
            return Err(StoreError::Validation(
                "id, task_id, mutation_id and now are required",
            ));
        }
        let title = step.title.trim();
        if title.is_empty() || title.chars().count() > 500 {
            return Err(StoreError::Validation("title must be 1..=500 characters"));
        }
        if !step.position.is_finite() || step.position < 0.0 {
            return Err(StoreError::Validation("position must be non-negative"));
        }
        if step
            .estimate_minutes
            .is_some_and(|value| !(1..=1440).contains(&value))
        {
            return Err(StoreError::Validation("estimate must be 1..=1440"));
        }
        if step
            .reminder_at
            .as_ref()
            .is_some_and(|value| value.trim().is_empty())
        {
            return Err(StoreError::Validation("reminder_at must not be empty"));
        }
        if self.mutation_exists(mutation_id)? {
            return Ok(false);
        }
        let transaction = self.connection.transaction()?;
        let task_exists: i64 = transaction.query_row(
            "SELECT count(*) FROM tasks WHERE id = ?1 AND deleted_at IS NULL",
            params![step.task_id],
            |row| row.get(0),
        )?;
        if task_exists == 0 {
            return Err(StoreError::Validation("task not found"));
        }
        transaction.execute(
            "INSERT INTO task_steps(id, task_id, title, is_done, position, estimate_minutes,
                reminder_at, version, updated_at)
             VALUES (?1, ?2, ?3, 0, ?4, ?5, ?6, 1, ?7)",
            params![
                step.id,
                step.task_id,
                title,
                step.position,
                step.estimate_minutes,
                step.reminder_at,
                now
            ],
        )?;
        let payload = serde_json::json!({
            "id": step.id,
            "task_id": step.task_id,
            "title": title,
            "is_done": false,
            "position": step.position,
            "estimate_minutes": step.estimate_minutes,
            "version": 1
        })
        .to_string();
        insert_outbox(
            &transaction,
            OutboxWrite {
                mutation_id,
                entity_type: "step",
                entity_id: &step.id,
                operation: "upsert",
                base_version: 0,
                payload: &payload,
                now,
            },
        )?;
        transaction.commit()?;
        Ok(true)
    }

    /// Applies a local step edit and queues its outbox row with a version guard.
    pub fn update_step(
        &mut self,
        step_id: &str,
        patch: &StepPatchLocal,
        expected_version: i64,
        mutation_id: &str,
        now: &str,
    ) -> StoreResult<bool> {
        if mutation_id.is_empty() || now.is_empty() {
            return Err(StoreError::Validation("mutation_id and now are required"));
        }
        if patch.title.is_none()
            && patch.is_done.is_none()
            && patch.position.is_none()
            && patch.estimate_minutes.is_none()
            && patch.reminder_at.is_none()
        {
            return Err(StoreError::Validation("empty step patch"));
        }
        if self.mutation_exists(mutation_id)? {
            return Ok(false);
        }
        let transaction = self.connection.transaction()?;
        let (task_id, current_title, is_done, position, estimate, reminder, version, deleted): (
            String,
            String,
            bool,
            f64,
            Option<i64>,
            Option<String>,
            i64,
            Option<String>,
        ) = transaction
            .query_row(
                "SELECT task_id, title, is_done, position, estimate_minutes, reminder_at, version,
                    deleted_at
                 FROM task_steps WHERE id = ?1",
                params![step_id],
                |row| {
                    Ok((
                        row.get(0)?,
                        row.get(1)?,
                        row.get(2)?,
                        row.get(3)?,
                        row.get(4)?,
                        row.get(5)?,
                        row.get(6)?,
                        row.get(7)?,
                    ))
                },
            )
            .optional()?
            .ok_or(StoreError::Validation("step not found"))?;
        if deleted.is_some() {
            return Err(StoreError::Validation("step is deleted"));
        }
        if version != expected_version {
            return Err(StoreError::Conflict {
                server_version: version,
            });
        }
        let title = patch
            .title
            .as_ref()
            .map(|value| value.trim().to_string())
            .unwrap_or(current_title);
        if title.is_empty() || title.chars().count() > 500 {
            return Err(StoreError::Validation("title must be 1..=500 characters"));
        }
        let is_done = patch.is_done.unwrap_or(is_done);
        let position = patch.position.unwrap_or(position);
        if !position.is_finite() || position < 0.0 {
            return Err(StoreError::Validation("position must be non-negative"));
        }
        let estimate = patch.estimate_minutes.unwrap_or(estimate);
        if estimate.is_some_and(|value| !(1..=1440).contains(&value)) {
            return Err(StoreError::Validation("estimate must be 1..=1440"));
        }
        let reminder = patch.reminder_at.clone().unwrap_or(reminder);
        if reminder.as_ref().is_some_and(|value| value.trim().is_empty()) {
            return Err(StoreError::Validation("reminder_at must not be empty"));
        }
        let next_version = version + 1;
        transaction.execute(
            "UPDATE task_steps SET title = ?2, is_done = ?3, position = ?4,
                estimate_minutes = ?5, reminder_at = ?6, version = ?7, updated_at = ?8
             WHERE id = ?1",
            params![
                step_id,
                title,
                is_done,
                position,
                estimate,
                reminder,
                next_version,
                now
            ],
        )?;
        let payload = serde_json::json!({
            "id": step_id,
            "task_id": task_id,
            "title": title,
            "is_done": is_done,
            "position": position,
            "estimate_minutes": estimate,
            "version": next_version
        })
        .to_string();
        insert_outbox(
            &transaction,
            OutboxWrite {
                mutation_id,
                entity_type: "step",
                entity_id: step_id,
                operation: "upsert",
                base_version: version,
                payload: &payload,
                now,
            },
        )?;
        transaction.commit()?;
        Ok(true)
    }

    /// Soft-deletes a step and queues a tombstone mutation.
    pub fn delete_step(
        &mut self,
        step_id: &str,
        expected_version: i64,
        mutation_id: &str,
        now: &str,
    ) -> StoreResult<bool> {
        if mutation_id.is_empty() || now.is_empty() {
            return Err(StoreError::Validation("mutation_id and now are required"));
        }
        if self.mutation_exists(mutation_id)? {
            return Ok(false);
        }
        let transaction = self.connection.transaction()?;
        let (version, deleted): (i64, Option<String>) = transaction
            .query_row(
                "SELECT version, deleted_at FROM task_steps WHERE id = ?1",
                params![step_id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?
            .ok_or(StoreError::Validation("step not found"))?;
        if deleted.is_some() {
            return Err(StoreError::Validation("step is deleted"));
        }
        if version != expected_version {
            return Err(StoreError::Conflict {
                server_version: version,
            });
        }
        let next_version = version + 1;
        transaction.execute(
            "UPDATE task_steps SET deleted_at = ?1, version = ?2, updated_at = ?1 WHERE id = ?3",
            params![now, next_version, step_id],
        )?;
        insert_outbox(
            &transaction,
            OutboxWrite {
                mutation_id,
                entity_type: "step",
                entity_id: step_id,
                operation: "delete",
                base_version: version,
                payload: "{}",
                now,
            },
        )?;
        transaction.commit()?;
        Ok(true)
    }

    pub fn step_by_id(&self, step_id: &str) -> StoreResult<Option<StoredStep>> {
        Ok(self
            .connection
            .query_row(
                "SELECT id, task_id, title, is_done, position, estimate_minutes, reminder_at,
                    version, updated_at, deleted_at
                 FROM task_steps WHERE id = ?1",
                params![step_id],
                map_step,
            )
            .optional()?)
    }

    pub fn steps_for_task(&self, task_id: &str) -> StoreResult<Vec<StoredStep>> {
        let mut statement = self.connection.prepare(
            "SELECT id, task_id, title, is_done, position, estimate_minutes, reminder_at,
                version, updated_at, deleted_at
             FROM task_steps
             WHERE task_id = ?1 AND deleted_at IS NULL
             ORDER BY position, id",
        )?;
        let rows = statement.query_map(params![task_id], map_step)?;
        let mut steps = Vec::new();
        for row in rows {
            steps.push(row?);
        }
        Ok(steps)
    }

    /// Creates a local tag. Tags are currently local-only and do not enter the task outbox.
    pub fn create_tag(&mut self, tag: &NewTag, now: &str) -> StoreResult<bool> {
        let name = tag.name.trim();
        let description = tag.description.trim();
        if tag.id.is_empty() || now.is_empty() || name.is_empty() || name.chars().count() > 60 {
            return Err(StoreError::Validation("tag name must be 1..=60 characters"));
        }
        if description.chars().count() > 2000 {
            return Err(StoreError::Validation("tag description must be at most 2000 characters"));
        }
        if !valid_tag_color(&tag.color) {
            return Err(StoreError::Validation("tag color must be #RRGGBB"));
        }
        let exists: i64 = self.connection.query_row(
            "SELECT count(*) FROM tags WHERE deleted_at IS NULL AND lower(name) = lower(?1)",
            params![name],
            |row| row.get(0),
        )?;
        if exists > 0 {
            return Err(StoreError::Validation("tag name already exists"));
        }
        self.connection.execute(
            "INSERT INTO tags(id, name, description, color, version, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, 1, ?5, ?5)",
            params![tag.id, name, description, tag.color.to_uppercase(), now],
        )?;
        Ok(true)
    }

    pub fn tags(&self) -> StoreResult<Vec<StoredTag>> {
        let mut statement = self.connection.prepare(
            "SELECT id, name, description, color, version, created_at, updated_at, deleted_at
             FROM tags WHERE deleted_at IS NULL ORDER BY lower(name), id",
        )?;
        let rows = statement.query_map([], map_tag)?;
        let mut tags = Vec::new();
        for row in rows {
            tags.push(row?);
        }
        Ok(tags)
    }

    pub fn tag_by_id(&self, tag_id: &str) -> StoreResult<Option<StoredTag>> {
        Ok(self
            .connection
            .query_row(
                "SELECT id, name, description, color, version, created_at, updated_at, deleted_at
                 FROM tags WHERE id = ?1 AND deleted_at IS NULL",
                params![tag_id],
                map_tag,
            )
            .optional()?)
    }

    pub fn all_task_tags(&self) -> StoreResult<Vec<TaskTag>> {
        let mut statement = self
            .connection
            .prepare("SELECT task_id, tag_id FROM task_tags ORDER BY task_id, tag_id")?;
        let rows = statement.query_map([], |row| {
            Ok(TaskTag {
                task_id: row.get(0)?,
                tag_id: row.get(1)?,
            })
        })?;
        let mut values = Vec::new();
        for row in rows {
            values.push(row?);
        }
        Ok(values)
    }

    pub fn set_task_tags(&mut self, task_id: &str, tag_ids: &[String]) -> StoreResult<bool> {
        let task_exists: i64 = self.connection.query_row(
            "SELECT count(*) FROM tasks WHERE id = ?1 AND deleted_at IS NULL",
            params![task_id],
            |row| row.get(0),
        )?;
        if task_exists == 0 {
            return Err(StoreError::Validation("task not found"));
        }
        let mut unique = Vec::new();
        for tag_id in tag_ids {
            if !unique.contains(tag_id) {
                unique.push(tag_id.clone());
            }
        }
        for tag_id in &unique {
            let exists: i64 = self.connection.query_row(
                "SELECT count(*) FROM tags WHERE id = ?1 AND deleted_at IS NULL",
                params![tag_id],
                |row| row.get(0),
            )?;
            if exists == 0 {
                return Err(StoreError::Validation("unknown tag"));
            }
        }
        let transaction = self.connection.transaction()?;
        transaction.execute("DELETE FROM task_tags WHERE task_id = ?1", params![task_id])?;
        for tag_id in unique {
            transaction.execute(
                "INSERT INTO task_tags(task_id, tag_id) VALUES (?1, ?2)",
                params![task_id, tag_id],
            )?;
        }
        transaction.commit()?;
        Ok(true)
    }

    pub fn tags_for_task(&self, task_id: &str) -> StoreResult<Vec<StoredTag>> {
        let mut statement = self.connection.prepare(
            "SELECT t.id, t.name, t.description, t.color, t.version, t.created_at,
                t.updated_at, t.deleted_at
             FROM tags t
             JOIN task_tags tt ON tt.tag_id = t.id
             WHERE tt.task_id = ?1 AND t.deleted_at IS NULL
             ORDER BY lower(t.name), t.id",
        )?;
        let rows = statement.query_map(params![task_id], map_tag)?;
        let mut tags = Vec::new();
        for row in rows {
            tags.push(row?);
        }
        Ok(tags)
    }

    fn mutation_exists(&self, mutation_id: &str) -> StoreResult<bool> {
        let existing: Option<String> = self
            .connection
            .query_row(
                "SELECT mutation_id FROM outbox WHERE mutation_id = ?1",
                params![mutation_id],
                |row| row.get(0),
            )
            .optional()?;
        Ok(existing.is_some())
    }

    pub fn pending_mutations(&self, limit: i64) -> StoreResult<Vec<OutboxEntry>> {
        let mut statement = self.connection.prepare(
            "SELECT mutation_id, entity_type, entity_id, operation, payload, request_hash,
                base_version, created_at, attempts, last_error
             FROM outbox ORDER BY created_at, mutation_id LIMIT ?1",
        )?;
        let rows = statement.query_map(params![limit], |row| {
            Ok(OutboxEntry {
                mutation_id: row.get(0)?,
                entity_type: row.get(1)?,
                entity_id: row.get(2)?,
                operation: row.get(3)?,
                payload: row.get(4)?,
                request_hash: row.get(5)?,
                base_version: row.get(6)?,
                created_at: row.get(7)?,
                attempts: row.get(8)?,
                last_error: row.get(9)?,
            })
        })?;
        let mut entries = Vec::new();
        for row in rows {
            entries.push(row?);
        }
        Ok(entries)
    }

    pub fn remove_mutation(&self, mutation_id: &str) -> StoreResult<()> {
        self.connection.execute(
            "DELETE FROM outbox WHERE mutation_id = ?1",
            params![mutation_id],
        )?;
        Ok(())
    }

    pub fn record_failure(&self, mutation_id: &str, error: &str) -> StoreResult<()> {
        self.connection.execute(
            "UPDATE outbox SET attempts = attempts + 1, last_error = ?2 WHERE mutation_id = ?1",
            params![mutation_id, error],
        )?;
        Ok(())
    }

    /// Applies pull changes with per-entity version monotonicity and tombstones; the caller has
    /// already mapped server payloads to `Change` values.
    pub fn apply_pull(&mut self, changes: &[Change]) -> StoreResult<PullOutcome> {
        let mut outcome = PullOutcome::default();
        let transaction = self.connection.transaction()?;
        for change in changes {
            match change.entity_type.as_str() {
                "habit" => {
                    apply_habit_pull(&transaction, change, &mut outcome)?;
                    continue;
                }
                "habit_log" => {
                    apply_habit_log_pull(&transaction, change, &mut outcome)?;
                    continue;
                }
                "list" => {
                    apply_list_pull(&transaction, change, &mut outcome)?;
                    continue;
                }
                "task" => {}
                "step" => {
                    apply_step_pull(&transaction, change, &mut outcome)?;
                    continue;
                }
                "note" => {
                    apply_note_pull(&transaction, change, &mut outcome)?;
                    continue;
                }
                _ => {
                    outcome.skipped_stale += 1;
                    continue;
                }
            }
            let local: Option<(i64,)> = transaction
                .query_row(
                    "SELECT version FROM tasks WHERE id = ?1",
                    params![change.entity_id],
                    |row| Ok((row.get(0)?,)),
                )
                .optional()?;
            if let Some((version,)) = local
                && version >= change.entity_version
            {
                outcome.skipped_stale += 1;
                continue;
            }
            let payload: serde_json::Value = serde_json::from_str(&change.payload)
                .map_err(|_| StoreError::Validation("pull payload is not JSON"))?;
            if change.operation == "delete" {
                let updated_at = payload
                    .get("updated_at")
                    .and_then(|value| value.as_str())
                    .unwrap_or_default();
                transaction.execute(
                    "UPDATE tasks SET deleted_at = COALESCE(?2, deleted_at), version = ?3 WHERE id = ?1",
                    params![change.entity_id, updated_at, change.entity_version],
                )?;
                outcome.applied += 1;
                continue;
            }
            let stored: StoredTask = serde_json::from_value(payload)
                .map_err(|_| StoreError::Validation("pull payload is not a task"))?;
            transaction.execute(
                "INSERT INTO task_lists(id, name, kind, version) VALUES (?1, 'Inbox', 'inbox', 1)
                     ON CONFLICT(id) DO NOTHING",
                params![stored.list_id],
            )?;
            transaction.execute(
                "INSERT INTO tasks(id, list_id, title, description, status, priority, all_day,
                        time_zone, due_at, due_local_date, version, updated_at, deleted_at, start_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)
                     ON CONFLICT(id) DO UPDATE SET list_id = excluded.list_id,
                        title = excluded.title, description = excluded.description,
                        status = excluded.status, priority = excluded.priority,
                        all_day = excluded.all_day, time_zone = excluded.time_zone,
                        due_at = excluded.due_at, due_local_date = excluded.due_local_date,
                        version = excluded.version, updated_at = excluded.updated_at,
                        deleted_at = excluded.deleted_at, start_at = excluded.start_at",
                params![
                    stored.id,
                    stored.list_id,
                    stored.title,
                    stored.description,
                    stored.status,
                    stored.priority,
                    stored.all_day,
                    stored.time_zone,
                    stored.due_at,
                    stored.due_local_date,
                    change.entity_version,
                    stored.updated_at,
                    stored.deleted_at,
                    stored.start_at
                ],
            )?;
            outcome.applied += 1;
        }
        transaction.commit()?;
        Ok(outcome)
    }

    /// Applies a local habit edit in one transaction. Server-visible field changes advance the
    /// version and queue an outbox mutation; local-only fields (icon, goal, start date,
    /// duration, reminder, auto-log) update locally without touching sync state.
    pub fn update_habit(
        &mut self,
        habit_id: &str,
        patch: &HabitPatchLocal,
        mutation_id: &str,
        now: &str,
    ) -> StoreResult<bool> {
        let is_empty = patch.title.is_none()
            && patch.schedule_type.is_none()
            && patch.weekdays.is_none()
            && patch.target_quantity.is_none()
            && patch.unit.is_none()
            && patch.paused.is_none()
            && patch.icon.is_none()
            && patch.goal_type.is_none()
            && patch.start_date.is_none()
            && patch.duration_days.is_none()
            && !patch.clear_duration
            && patch.reminder_time.is_none()
            && !patch.clear_reminder
            && patch.auto_log.is_none();
        if mutation_id.is_empty() || now.is_empty() || is_empty {
            return Err(StoreError::Validation("empty habit patch"));
        }
        if let Some(title) = &patch.title
            && (title.trim().is_empty() || title.chars().count() > 200)
        {
            return Err(StoreError::Validation("invalid habit title"));
        }
        if let Some(target) = patch.target_quantity
            && !(1..=1000).contains(&target)
        {
            return Err(StoreError::Validation("invalid habit target"));
        }
        if let Some(unit) = &patch.unit
            && (unit.trim().is_empty() || unit.chars().count() > 20)
        {
            return Err(StoreError::Validation("invalid habit unit"));
        }
        if let Some(icon) = &patch.icon
            && !valid_habit_icon(icon)
        {
            return Err(StoreError::Validation("invalid habit icon"));
        }
        if let Some(goal_type) = &patch.goal_type
            && !valid_habit_goal(goal_type)
        {
            return Err(StoreError::Validation("invalid habit goal"));
        }
        if let Some(start_date) = &patch.start_date
            && !valid_habit_date(start_date)
        {
            return Err(StoreError::Validation("invalid habit start date"));
        }
        if let Some(duration) = patch.duration_days
            && !(1..=3650).contains(&duration)
        {
            return Err(StoreError::Validation("invalid habit duration"));
        }
        if patch.clear_duration && patch.duration_days.is_some() {
            return Err(StoreError::Validation("invalid habit duration"));
        }
        if let Some(time) = &patch.reminder_time
            && !valid_habit_time(time)
        {
            return Err(StoreError::Validation("invalid habit reminder"));
        }
        if patch.clear_reminder && patch.reminder_time.is_some() {
            return Err(StoreError::Validation("invalid habit reminder"));
        }
        if mutation_exists(&self.connection, mutation_id)? {
            return Ok(false);
        }
        let transaction = self.connection.transaction()?;
        let row = transaction
            .query_row(
                "SELECT id, title, schedule_type, weekdays, target_quantity, unit, time_zone,
                    paused_at, version, updated_at, deleted_at, icon, goal_type, start_date,
                    duration_days, reminder_time, auto_log
                 FROM habits WHERE id = ?1",
                params![habit_id],
                map_habit,
            )
            .optional()?
            .ok_or(StoreError::Validation("habit not found"))?;
        if row.deleted_at.is_some() {
            return Err(StoreError::Validation("habit is deleted"));
        }
        let title = patch
            .title
            .as_ref()
            .map(|value| value.trim().to_string())
            .unwrap_or_else(|| row.title.clone());
        let schedule_type = patch
            .schedule_type
            .clone()
            .unwrap_or_else(|| row.schedule_type.clone());
        if !matches!(schedule_type.as_str(), "daily" | "weekly" | "weekdays") {
            return Err(StoreError::Validation("invalid habit schedule"));
        }
        let weekdays: Option<Vec<i16>> = if schedule_type == "weekly" {
            let days = patch
                .weekdays
                .clone()
                .or_else(|| row.weekdays.clone())
                .ok_or(StoreError::Validation("weekly habits need weekdays"))?;
            let mut sorted = days;
            sorted.sort_unstable();
            sorted.dedup();
            if sorted.is_empty()
                || sorted.len() > 7
                || sorted.iter().any(|day| !(1..=7).contains(day))
            {
                return Err(StoreError::Validation("invalid weekdays"));
            }
            Some(sorted)
        } else {
            None
        };
        let goal_type = patch
            .goal_type
            .clone()
            .unwrap_or_else(|| row.goal_type.clone());
        let target = patch.target_quantity.unwrap_or(row.target_quantity);
        let unit = patch
            .unit
            .as_ref()
            .map(|value| value.trim().to_string())
            .unwrap_or_else(|| row.unit.clone());
        let icon = patch
            .icon
            .as_ref()
            .map(|value| value.trim().to_string())
            .unwrap_or_else(|| row.icon.clone());
        let start_date = patch
            .start_date
            .clone()
            .unwrap_or_else(|| row.start_date.clone());
        let duration_days = if patch.clear_duration {
            None
        } else if patch.duration_days.is_some() {
            patch.duration_days
        } else {
            row.duration_days
        };
        let reminder_time = if patch.clear_reminder {
            None
        } else if patch.reminder_time.is_some() {
            patch
                .reminder_time
                .as_ref()
                .map(|value| value.trim().to_string())
        } else {
            row.reminder_time.clone()
        };
        let auto_log = patch.auto_log.unwrap_or(row.auto_log);
        let paused_at = match patch.paused {
            Some(true) => Some(now.to_string()),
            Some(false) => None,
            None => row.paused_at.clone(),
        };
        let title_changed = title != row.title;
        let schedule_changed = schedule_type != row.schedule_type;
        let weekdays_changed = weekdays != row.weekdays;
        let target_changed = target != row.target_quantity;
        let unit_changed = unit != row.unit;
        let paused_changed = paused_at != row.paused_at;
        let server_changed = title_changed
            || schedule_changed
            || weekdays_changed
            || target_changed
            || unit_changed
            || paused_changed;
        let version = if server_changed {
            row.version + 1
        } else {
            row.version
        };
        let updated_at = if server_changed {
            now.to_string()
        } else {
            row.updated_at.clone()
        };
        let weekdays_json = weekdays
            .as_ref()
            .map(|days| serde_json::to_string(days).unwrap_or_else(|_| "[]".to_string()));
        transaction.execute(
            "UPDATE habits SET title = ?2, schedule_type = ?3, weekdays = ?4,
                target_quantity = ?5, unit = ?6, paused_at = ?7, version = ?8, updated_at = ?9,
                icon = ?10, goal_type = ?11, start_date = ?12, duration_days = ?13,
                reminder_time = ?14, auto_log = ?15
             WHERE id = ?1",
            params![
                habit_id,
                title,
                schedule_type,
                weekdays_json,
                target,
                unit,
                paused_at,
                version,
                updated_at,
                icon,
                goal_type,
                start_date,
                duration_days,
                reminder_time,
                if auto_log { 1 } else { 0 },
            ],
        )?;
        if server_changed {
            let mut payload = serde_json::Map::new();
            if title_changed {
                payload.insert("title".to_string(), serde_json::Value::String(title));
            }
            if schedule_changed {
                payload.insert(
                    "schedule_type".to_string(),
                    serde_json::Value::String(schedule_type),
                );
            }
            if weekdays_changed || schedule_changed {
                if let Some(value) = &weekdays {
                    payload.insert(
                        "weekdays".to_string(),
                        serde_json::Value::Array(
                            value.iter().map(|day| serde_json::Value::from(*day)).collect(),
                        ),
                    );
                }
            }
            if target_changed {
                payload.insert(
                    "target_quantity".to_string(),
                    serde_json::Value::from(target),
                );
            }
            if unit_changed {
                payload.insert("unit".to_string(), serde_json::Value::String(unit));
            }
            if let Some(value) = patch.paused {
                payload.insert("paused".to_string(), serde_json::Value::Bool(value));
            }
            let payload = serde_json::Value::Object(payload).to_string();
            insert_outbox(
                &transaction,
                OutboxWrite {
                    mutation_id,
                    entity_type: "habit",
                    entity_id: habit_id,
                    operation: "upsert",
                    base_version: row.version,
                    payload: &payload,
                    now,
                },
            )?;
        }
        transaction.commit()?;
        Ok(true)
    }

    /// Creates a habit locally and queues its push mutation in the same transaction.
    pub fn create_habit(
        &mut self,
        habit: &NewHabit,
        mutation_id: &str,
        now: &str,
    ) -> StoreResult<bool> {
        let title = habit.title.trim();
        if habit.id.is_empty() || title.is_empty() || title.chars().count() > 200 {
            return Err(StoreError::Validation("invalid habit"));
        }
        if !matches!(habit.schedule_type.as_str(), "daily" | "weekly" | "weekdays")
            || habit.unit.trim().is_empty()
            || habit.unit.chars().count() > 20
            || habit.time_zone.is_empty()
        {
            return Err(StoreError::Validation("invalid habit"));
        }
        if !valid_habit_goal(&habit.goal_type) || !valid_habit_icon(&habit.icon) {
            return Err(StoreError::Validation("invalid habit"));
        }
        let target_quantity = habit.target_quantity;
        if !(1..=1000).contains(&target_quantity) {
            return Err(StoreError::Validation("invalid habit"));
        }
        if let Some(duration) = habit.duration_days
            && !(1..=3650).contains(&duration)
        {
            return Err(StoreError::Validation("invalid habit duration"));
        }
        if let Some(time) = &habit.reminder_time
            && !valid_habit_time(time)
        {
            return Err(StoreError::Validation("invalid habit reminder"));
        }
        let start_date = if habit.start_date.trim().is_empty() {
            if now.len() < 10 || !valid_habit_date(&now[..10]) {
                return Err(StoreError::Validation("invalid habit start date"));
            }
            now[..10].to_string()
        } else if valid_habit_date(habit.start_date.trim()) {
            habit.start_date.trim().to_string()
        } else {
            return Err(StoreError::Validation("invalid habit start date"));
        };
        let sorted_weekdays: Option<Vec<i16>> = habit.weekdays.as_ref().map(|days| {
            let mut sorted = days.clone();
            sorted.sort_unstable();
            sorted.dedup();
            sorted
        });
        if habit.schedule_type == "weekly" {
            let Some(days) = &sorted_weekdays else {
                return Err(StoreError::Validation("weekly habits need weekdays"));
            };
            if days.is_empty()
                || days.len() > 7
                || days.iter().any(|day| !(1..=7).contains(day))
            {
                return Err(StoreError::Validation("weekly habits need weekdays"));
            }
        }
        if mutation_id.is_empty() || now.is_empty() {
            return Err(StoreError::Validation("mutation_id and now are required"));
        }
        if mutation_exists(&self.connection, mutation_id)? {
            return Ok(false);
        }
        let transaction = self.connection.transaction()?;
        let weekdays = if habit.schedule_type == "weekly" {
            sorted_weekdays.as_ref()
        } else {
            None
        };
        let weekdays_json = weekdays
            .map(|days| serde_json::to_string(days).unwrap_or_else(|_| "[]".to_string()));
        let icon = habit.icon.trim();
        let reminder_time = habit
            .reminder_time
            .as_ref()
            .map(|value| value.trim().to_string());
        transaction.execute(
            "INSERT INTO habits(id, title, schedule_type, weekdays, target_quantity, unit,
                time_zone, version, updated_at, icon, goal_type, start_date, duration_days,
                reminder_time, auto_log, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 1, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)",
            params![
                habit.id,
                title,
                habit.schedule_type,
                weekdays_json,
                target_quantity,
                habit.unit.trim(),
                habit.time_zone,
                now,
                icon,
                habit.goal_type,
                start_date,
                habit.duration_days,
                reminder_time,
                if habit.auto_log { 1 } else { 0 },
                now,
            ],
        )?;
        let payload = serde_json::json!({
            "id": habit.id,
            "title": title,
            "schedule_type": habit.schedule_type,
            "weekdays": weekdays,
            "target_quantity": target_quantity,
            "unit": habit.unit.trim(),
            "time_zone": habit.time_zone,
        })
        .to_string();
        insert_outbox(
            &transaction,
            OutboxWrite {
                mutation_id,
                entity_type: "habit",
                entity_id: &habit.id,
                operation: "upsert",
                base_version: 0,
                payload: &payload,
                now,
            },
        )?;
        transaction.commit()?;
        Ok(true)
    }

    pub fn habits(&self) -> StoreResult<Vec<StoredHabit>> {
        let mut statement = self.connection.prepare(
            "SELECT id, title, schedule_type, weekdays, target_quantity, unit, time_zone,
                paused_at, version, updated_at, deleted_at, icon, goal_type, start_date,
                duration_days, reminder_time, auto_log
             FROM habits WHERE deleted_at IS NULL ORDER BY created_at DESC, title, id",
        )?;
        let rows = statement.query_map([], map_habit)?;
        let mut habits = Vec::new();
        for row in rows {
            habits.push(row?);
        }
        Ok(habits)
    }

    /// Upserts the single log for (habit, date) and queues its push mutation; same-date edits
    /// reuse the local row and base version.
    pub fn upsert_habit_log(
        &mut self,
        habit_id: &str,
        log_date: &str,
        quantity: i64,
        status: &str,
        mutation_id: &str,
        now: &str,
    ) -> StoreResult<bool> {
        let date_ok = log_date.len() == 10
            && log_date.as_bytes()[4] == b'-'
            && log_date.as_bytes()[7] == b'-';
        if habit_id.is_empty()
            || !date_ok
            || !(0..=1000).contains(&quantity)
            || !matches!(status, "done" | "skipped")
            || mutation_id.is_empty()
            || now.is_empty()
        {
            return Err(StoreError::Validation("invalid habit log"));
        }
        if mutation_exists(&self.connection, mutation_id)? {
            return Ok(false);
        }
        let transaction = self.connection.transaction()?;
        let habit = transaction
            .query_row(
                "SELECT id FROM habits WHERE id = ?1 AND deleted_at IS NULL",
                params![habit_id],
                |row| row.get::<_, String>(0),
            )
            .optional()?
            .ok_or(StoreError::Validation("habit not found"))?;
        debug_assert_eq!(habit, habit_id);
        let existing: Option<(String, i64)> = transaction
            .query_row(
                "SELECT id, version FROM habit_logs WHERE habit_id = ?1 AND log_date = ?2",
                params![habit_id, log_date],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?;
        let (log_id, base_version) = match existing {
            Some((id, version)) => {
                transaction.execute(
                    "UPDATE habit_logs SET quantity = ?2, status = ?3, version = ?4, updated_at = ?5
                     WHERE id = ?1",
                    params![id, quantity, status, version + 1, now],
                )?;
                (id, version)
            }
            None => {
                let id = uuid::Uuid::new_v4().to_string();
                transaction.execute(
                    "INSERT INTO habit_logs(id, habit_id, log_date, quantity, status, version, updated_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, 1, ?6)",
                    params![id, habit_id, log_date, quantity, status, now],
                )?;
                (id, 0)
            }
        };
        let payload = serde_json::json!({
            "habit_id": habit_id,
            "log_date": log_date,
            "quantity": quantity,
            "status": status
        })
        .to_string();
        insert_outbox(
            &transaction,
            OutboxWrite {
                mutation_id,
                entity_type: "habit_log",
                entity_id: &log_id,
                operation: "upsert",
                base_version,
                payload: &payload,
                now,
            },
        )?;
        transaction.commit()?;
        Ok(true)
    }

    pub fn habit_logs(
        &self,
        habit_id: &str,
        from: &str,
        to: &str,
    ) -> StoreResult<Vec<StoredHabitLog>> {
        let mut statement = self.connection.prepare(
            "SELECT id, habit_id, log_date, quantity, status, version, updated_at, note, mood
             FROM habit_logs WHERE habit_id = ?1 AND log_date BETWEEN ?2 AND ?3
             ORDER BY log_date, id",
        )?;
        let rows = statement.query_map(params![habit_id, from, to], map_habit_log)?;
        let mut logs = Vec::new();
        for row in rows {
            logs.push(row?);
        }
        Ok(logs)
    }

    /// Saves the local-only journal (note + mood) for an existing habit log row without
    /// advancing its sync version or queueing a mutation.
    pub fn update_habit_log_journal(
        &mut self,
        habit_id: &str,
        log_date: &str,
        note: &str,
        mood: Option<i64>,
    ) -> StoreResult<StoredHabitLog> {
        if habit_id.is_empty() || !valid_habit_date(log_date) {
            return Err(StoreError::Validation("invalid habit log"));
        }
        if note.chars().count() > 2000 {
            return Err(StoreError::Validation("invalid habit log note"));
        }
        if let Some(value) = mood
            && !(1..=5).contains(&value)
        {
            return Err(StoreError::Validation("invalid habit log mood"));
        }
        let changed = self.connection.execute(
            "UPDATE habit_logs SET note = ?1, mood = ?2 WHERE habit_id = ?3 AND log_date = ?4",
            params![note.trim(), mood, habit_id, log_date],
        )?;
        if changed == 0 {
            return Err(StoreError::Validation("habit log not found"));
        }
        let log = self.connection.query_row(
            "SELECT id, habit_id, log_date, quantity, status, version, updated_at, note, mood
             FROM habit_logs WHERE habit_id = ?1 AND log_date = ?2",
            params![habit_id, log_date],
            map_habit_log,
        )?;
        Ok(log)
    }

    /// Soft-deletes a habit and queues a tombstone mutation.
    pub fn delete_habit(
        &mut self,
        habit_id: &str,
        expected_version: i64,
        mutation_id: &str,
        now: &str,
    ) -> StoreResult<bool> {
        if mutation_id.is_empty() || now.is_empty() {
            return Err(StoreError::Validation("mutation_id and now are required"));
        }
        if mutation_exists(&self.connection, mutation_id)? {
            return Ok(false);
        }
        let transaction = self.connection.transaction()?;
        let (version, deleted): (i64, Option<String>) = transaction
            .query_row(
                "SELECT version, deleted_at FROM habits WHERE id = ?1",
                params![habit_id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?
            .ok_or(StoreError::Validation("habit not found"))?;
        if deleted.is_some() {
            return Err(StoreError::Validation("habit is deleted"));
        }
        if version != expected_version {
            return Err(StoreError::Conflict { server_version: version });
        }
        let new_version = version + 1;
        transaction.execute(
            "UPDATE habits SET deleted_at = ?1, version = ?2, updated_at = ?1 WHERE id = ?3",
            params![now, new_version, habit_id],
        )?;
        insert_outbox(
            &transaction,
            OutboxWrite {
                mutation_id,
                entity_type: "habit",
                entity_id: habit_id,
                operation: "delete",
                base_version: version,
                payload: "{}",
                now,
            },
        )?;
        transaction.commit()?;
        Ok(true)
    }
    /// Records a conflict together with the server entity so the user can resolve it later.
    pub fn record_conflict(
        &mut self,
        mutation_id: &str,
        entity_type: &str,
        entity_id: &str,
        server_entity: &str,
        server_version: i64,
        now: &str,
    ) -> StoreResult<()> {
        self.connection.execute(
            "INSERT INTO sync_conflicts(mutation_id, entity_type, entity_id, server_entity,
                server_version, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(mutation_id) DO UPDATE SET entity_type=excluded.entity_type,
                entity_id=excluded.entity_id, server_entity=excluded.server_entity,
                server_version=excluded.server_version, created_at=excluded.created_at",
            params![
                mutation_id,
                entity_type,
                entity_id,
                server_entity,
                server_version,
                now
            ],
        )?;
        Ok(())
    }

    /// Drops conflict entries whose pending mutation is gone (resolved elsewhere or discarded).
    pub fn prune_conflicts(&self) -> StoreResult<usize> {
        Ok(self.connection.execute(
            "DELETE FROM sync_conflicts WHERE NOT EXISTS
                (SELECT 1 FROM outbox WHERE outbox.mutation_id = sync_conflicts.mutation_id)",
            [],
        )?)
    }

    pub fn conflicts(&self) -> StoreResult<Vec<ConflictEntry>> {
        let mut statement = self.connection.prepare(
            "SELECT mutation_id, entity_type, entity_id, server_entity, server_version, created_at
             FROM sync_conflicts ORDER BY created_at, mutation_id",
        )?;
        let rows = statement.query_map([], |row| {
            Ok(ConflictEntry {
                mutation_id: row.get(0)?,
                entity_type: row.get(1)?,
                entity_id: row.get(2)?,
                server_entity: row.get(3)?,
                server_version: row.get(4)?,
                created_at: row.get(5)?,
            })
        })?;
        let mut conflicts = Vec::new();
        for row in rows {
            conflicts.push(row?);
        }
        Ok(conflicts)
    }

    /// Keeps the server state, drops the local mutation and its conflict record.
    pub fn resolve_conflict_keep_server(&mut self, mutation_id: &str) -> StoreResult<bool> {
        let conflict = self
            .conflicts()?
            .into_iter()
            .find(|entry| entry.mutation_id == mutation_id);
        let Some(conflict) = conflict else {
            return Ok(false);
        };
        self.force_apply_snapshot(
            &conflict.entity_type,
            &conflict.entity_id,
            &conflict.server_entity,
            conflict.server_version,
        )?;
        self.remove_mutation(mutation_id)?;
        self.remove_conflict(mutation_id)?;
        Ok(true)
    }

    /// Retries the same mutation against the server on the next sync.
    pub fn resolve_conflict_retry(&self, mutation_id: &str) -> StoreResult<bool> {
        let changed = self.connection.execute(
            "UPDATE outbox SET attempts = 0, last_error = NULL WHERE mutation_id = ?1",
            params![mutation_id],
        )?;
        if changed == 0 {
            return Ok(false);
        }
        self.remove_conflict(mutation_id)?;
        Ok(true)
    }

    /// Rebases the mutation on the server version, overwriting it on the next sync.
    pub fn resolve_conflict_overwrite(&self, mutation_id: &str) -> StoreResult<bool> {
        let conflict = self
            .conflicts()?
            .into_iter()
            .find(|entry| entry.mutation_id == mutation_id);
        let Some(conflict) = conflict else {
            return Ok(false);
        };
        let changed = self.connection.execute(
            "UPDATE outbox SET base_version = ?2, attempts = 0, last_error = NULL
             WHERE mutation_id = ?1",
            params![mutation_id, conflict.server_version],
        )?;
        if changed == 0 {
            return Ok(false);
        }
        self.remove_conflict(mutation_id)?;
        Ok(true)
    }

    fn remove_conflict(&self, mutation_id: &str) -> StoreResult<()> {
        self.connection.execute(
            "DELETE FROM sync_conflicts WHERE mutation_id = ?1",
            params![mutation_id],
        )?;
        Ok(())
    }

    /// Forces a server snapshot into the local store (conflict resolution "server wins"),
    /// ignoring local versions and removing nothing else.
    pub fn force_apply_snapshot(
        &mut self,
        entity_type: &str,
        _entity_id: &str,
        payload: &str,
        version: i64,
    ) -> StoreResult<()> {
        let value: serde_json::Value = serde_json::from_str(payload)
            .map_err(|_| StoreError::Validation("snapshot payload is not JSON"))?;
        let transaction = self.connection.transaction()?;
        match entity_type {
            "habit" => {
                let stored: StoredHabit = serde_json::from_value(value)
                    .map_err(|_| StoreError::Validation("snapshot is not a habit"))?;
                let weekdays = stored
                    .weekdays
                    .as_ref()
                    .map(|days| serde_json::to_string(days).unwrap_or_else(|_| "[]".to_string()));
                transaction.execute(
                    "INSERT INTO habits(id, title, schedule_type, weekdays, target_quantity, unit,
                        time_zone, paused_at, version, updated_at, deleted_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
                     ON CONFLICT(id) DO UPDATE SET title = excluded.title,
                        schedule_type = excluded.schedule_type, weekdays = excluded.weekdays,
                        target_quantity = excluded.target_quantity, unit = excluded.unit,
                        time_zone = excluded.time_zone, paused_at = excluded.paused_at,
                        version = excluded.version, updated_at = excluded.updated_at,
                        deleted_at = excluded.deleted_at",
                    params![
                        stored.id,
                        stored.title,
                        stored.schedule_type,
                        weekdays,
                        stored.target_quantity,
                        stored.unit,
                        stored.time_zone,
                        stored.paused_at,
                        version,
                        stored.updated_at,
                        stored.deleted_at
                    ],
                )?;
            }
            "habit_log" => {
                let stored: StoredHabitLog = serde_json::from_value(value)
                    .map_err(|_| StoreError::Validation("snapshot is not a habit log"))?;
                transaction.execute(
                    "INSERT INTO habit_logs(id, habit_id, log_date, quantity, status, version, updated_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
                     ON CONFLICT(id) DO UPDATE SET habit_id = excluded.habit_id,
                        log_date = excluded.log_date, quantity = excluded.quantity,
                        status = excluded.status, version = excluded.version,
                        updated_at = excluded.updated_at",
                    params![
                        stored.id,
                        stored.habit_id,
                        stored.log_date,
                        stored.quantity,
                        stored.status,
                        version,
                        stored.updated_at
                    ],
                )?;
            }
            "task" => {
                let stored: StoredTask = serde_json::from_value(value)
                    .map_err(|_| StoreError::Validation("snapshot is not a task"))?;
                transaction.execute(
                    "INSERT INTO tasks(id, list_id, title, description, status, priority, all_day,
                        time_zone, due_at, due_local_date, version, updated_at, deleted_at, start_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)
                     ON CONFLICT(id) DO UPDATE SET list_id = excluded.list_id,
                        title = excluded.title, description = excluded.description,
                        status = excluded.status, priority = excluded.priority,
                        all_day = excluded.all_day, time_zone = excluded.time_zone,
                        due_at = excluded.due_at, due_local_date = excluded.due_local_date,
                        version = excluded.version, updated_at = excluded.updated_at,
                        deleted_at = excluded.deleted_at, start_at = excluded.start_at",
                    params![
                        stored.id,
                        stored.list_id,
                        stored.title,
                        stored.description,
                        stored.status,
                        stored.priority,
                        stored.all_day,
                        stored.time_zone,
                        stored.due_at,
                        stored.due_local_date,
                        version,
                        stored.updated_at,
                        stored.deleted_at,
                        stored.start_at
                    ],
                )?;
            }
            "note" => {
                let stored: StoredNote = serde_json::from_value(value)
                    .map_err(|_| StoreError::Validation("snapshot is not a note"))?;
                let created_at = if stored.created_at.is_empty() {
                    stored.updated_at.clone()
                } else {
                    stored.created_at.clone()
                };
                transaction.execute(
                    "INSERT INTO notes(id, title, content, task_id, version, created_at, updated_at, deleted_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
                     ON CONFLICT(id) DO UPDATE SET title = excluded.title,
                        content = excluded.content, task_id = excluded.task_id,
                        version = excluded.version, updated_at = excluded.updated_at,
                        deleted_at = excluded.deleted_at",
                    params![
                        stored.id,
                        stored.title,
                        stored.content,
                        stored.task_id,
                        version,
                        created_at,
                        stored.updated_at,
                        stored.deleted_at
                    ],
                )?;
            }
            _ => return Err(StoreError::Validation("unsupported snapshot entity")),
        }
        transaction.commit()?;
        Ok(())
    }

    pub fn set_cursor_value(&self, value: &str) -> StoreResult<()> {
        self.connection.execute(
            "INSERT INTO sync_state(key, value) VALUES ('pull_cursor', ?1)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![value],
        )?;
        Ok(())
    }

    pub fn clear_cursor(&self) -> StoreResult<()> {
        self.connection
            .execute("DELETE FROM sync_state WHERE key = 'pull_cursor'", [])?;
        Ok(())
    }

    pub fn cursor_value(&self) -> StoreResult<Option<String>> {
        self.connection
            .query_row(
                "SELECT value FROM sync_state WHERE key = 'pull_cursor'",
                [],
                |row| row.get(0),
            )
            .optional()
            .map_err(StoreError::from)
    }

    pub fn meta_value(&self, key: &str) -> StoreResult<Option<String>> {
        self.connection
            .query_row(
                "SELECT value FROM local_meta WHERE key = ?1",
                params![key],
                |row| row.get(0),
            )
            .optional()
            .map_err(StoreError::from)
    }

    pub fn set_meta_value(&self, key: &str, value: &str) -> StoreResult<()> {
        self.connection.execute(
            "INSERT INTO local_meta(key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![key, value],
        )?;
        Ok(())
    }
}

fn insert_task(transaction: &Transaction<'_>, task: &NewTask, now: &str) -> StoreResult<()> {
    transaction.execute(
        "INSERT INTO tasks(id, list_id, title, time_zone, all_day, due_at, due_local_date,
            reminder_at, version, updated_at, status, priority, description, start_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 1, ?9, 'todo', ?10, '', ?11)
         ON CONFLICT(id) DO UPDATE SET title = excluded.title, updated_at = excluded.updated_at,
            version = tasks.version + 1",
        params![
            task.id,
            task.list_id,
            task.title.trim(),
            task.time_zone,
            task.all_day,
            task.due_at,
            task.due_local_date,
            task.reminder_at,
            now,
            task.priority,
            task.start_at
        ],
    )?;
    Ok(())
}

struct OutboxWrite<'a> {
    mutation_id: &'a str,
    entity_type: &'a str,
    entity_id: &'a str,
    operation: &'a str,
    base_version: i64,
    payload: &'a str,
    now: &'a str,
}

fn apply_list_pull(
    transaction: &Transaction<'_>,
    change: &Change,
    outcome: &mut PullOutcome,
) -> StoreResult<()> {
    let local: Option<(i64,)> = transaction
        .query_row(
            "SELECT version FROM task_lists WHERE id = ?1",
            params![change.entity_id],
            |row| Ok((row.get(0)?,)),
        )
        .optional()?;
    if let Some((version,)) = local
        && version >= change.entity_version
    {
        outcome.skipped_stale += 1;
        return Ok(());
    }
    let payload: serde_json::Value = serde_json::from_str(&change.payload)
        .map_err(|_| StoreError::Validation("list pull payload is not JSON"))?;
    if change.operation == "delete" {
        let deleted_at = payload
            .get("deleted_at")
            .and_then(|value| value.as_str())
            .unwrap_or_default();
        transaction.execute(
            "UPDATE task_lists SET deleted_at = COALESCE(?2, deleted_at), version = ?3
             WHERE id = ?1",
            params![change.entity_id, deleted_at, change.entity_version],
        )?;
        outcome.applied += 1;
        return Ok(());
    }
    let stored: StoredList = serde_json::from_value(payload)
        .map_err(|_| StoreError::Validation("pull payload is not a list"))?;
    let layout = if stored.layout.is_empty() {
        "list".to_string()
    } else {
        stored.layout
    };
    transaction.execute(
        "INSERT INTO task_lists(id, name, kind, description, color, icon, parent_id, layout, sort_order, version, deleted_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, NULL)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, kind = excluded.kind,
            description = excluded.description, color = excluded.color,
            icon = excluded.icon, parent_id = excluded.parent_id, layout = excluded.layout,
            sort_order = excluded.sort_order,
            version = excluded.version, deleted_at = NULL",
        params![
            stored.id,
            stored.name,
            stored.kind,
            stored.description,
            stored.color,
            stored.icon,
            stored.parent_id,
            layout,
            stored.sort_order,
            change.entity_version
        ],
    )?;
    outcome.applied += 1;
    Ok(())
}

fn validate_note(title: &str, content: &str) -> StoreResult<()> {
    if title.chars().count() > 200 {
        return Err(StoreError::Validation(
            "note title must be <= 200 characters",
        ));
    }
    if content.chars().count() > 20000 {
        return Err(StoreError::Validation(
            "note content must be <= 20000 characters",
        ));
    }
    if title.trim().is_empty() && content.trim().is_empty() {
        return Err(StoreError::Validation("note title or content is required"));
    }
    Ok(())
}

fn validate_note_folder_name(name: &str) -> StoreResult<String> {
    let trimmed = name.trim();
    let count = trimmed.chars().count();
    if count == 0 || count > 60 {
        return Err(StoreError::Validation("note folder name must be 1..=60 characters"));
    }
    Ok(trimmed.to_string())
}

fn ensure_note_folder_exists(connection: &Connection, folder_id: &str) -> StoreResult<()> {
    let exists: i64 = connection.query_row(
        "SELECT count(*) FROM note_folders WHERE id = ?1",
        params![folder_id],
        |row| row.get(0),
    )?;
    if exists == 0 {
        return Err(StoreError::Validation("note folder not found"));
    }
    Ok(())
}

fn map_note(row: &rusqlite::Row<'_>) -> rusqlite::Result<StoredNote> {
    Ok(StoredNote {
        id: row.get(0)?,
        title: row.get(1)?,
        content: row.get(2)?,
        task_id: row.get(3)?,
        version: row.get(4)?,
        created_at: row.get(5)?,
        updated_at: row.get(6)?,
        deleted_at: row.get(7)?,
        folder_id: row.get(8)?,
    })
}

fn map_note_folder(row: &rusqlite::Row<'_>) -> rusqlite::Result<StoredNoteFolder> {
    Ok(StoredNoteFolder {
        id: row.get(0)?,
        name: row.get(1)?,
        parent_id: row.get(2)?,
        sort_order: row.get(3)?,
        created_at: row.get(4)?,
        updated_at: row.get(5)?,
    })
}

fn insert_outbox(transaction: &Transaction<'_>, entry: OutboxWrite<'_>) -> StoreResult<()> {
    transaction.execute(
        "INSERT INTO outbox(mutation_id, entity_type, entity_id, operation, payload, request_hash,
            base_version, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        params![
            entry.mutation_id,
            entry.entity_type,
            entry.entity_id,
            entry.operation,
            entry.payload,
            format!(
                "{}:{}:{}",
                entry.operation, entry.entity_id, entry.mutation_id
            ),
            entry.base_version,
            entry.now
        ],
    )?;
    Ok(())
}

fn load_task(transaction: &Transaction<'_>, task_id: &str) -> StoreResult<Option<StoredTask>> {
    transaction
        .query_row(
            "SELECT id, list_id, title, description, status, priority, all_day, time_zone,
                due_at, due_local_date, reminder_at, version, updated_at, deleted_at,
                start_at
             FROM tasks WHERE id = ?1",
            params![task_id],
            map_task,
        )
        .optional()
        .map_err(StoreError::from)
}

fn apply_step_pull(
    transaction: &rusqlite::Transaction<'_>,
    change: &Change,
    outcome: &mut PullOutcome,
) -> StoreResult<()> {
    let local: Option<(i64,)> = transaction
        .query_row(
            "SELECT version FROM task_steps WHERE id = ?1",
            params![change.entity_id],
            |row| Ok((row.get(0)?,)),
        )
        .optional()?;
    if let Some((version,)) = local
        && version >= change.entity_version
    {
        outcome.skipped_stale += 1;
        return Ok(());
    }
    let payload: serde_json::Value = serde_json::from_str(&change.payload)
        .map_err(|_| StoreError::Validation("pull payload is not JSON"))?;
    if change.operation == "delete" {
        let deleted_at = payload
            .get("deleted_at")
            .or_else(|| payload.get("updated_at"))
            .and_then(|value| value.as_str())
            .unwrap_or_default();
        transaction.execute(
            "UPDATE task_steps SET deleted_at = COALESCE(?2, deleted_at), version = ?3,
                updated_at = COALESCE(?2, updated_at) WHERE id = ?1",
            params![change.entity_id, deleted_at, change.entity_version],
        )?;
        outcome.applied += 1;
        return Ok(());
    }
    if payload.get("task_id").and_then(|value| value.as_str()).is_none() {
        outcome.skipped_stale += 1;
        return Ok(());
    }
    let stored: StoredStep = serde_json::from_value(payload)
        .map_err(|_| StoreError::Validation("pull payload is not a step"))?;
    transaction.execute(
        "INSERT INTO task_steps(id, task_id, title, is_done, position, estimate_minutes,
            version, updated_at, deleted_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
         ON CONFLICT(id) DO UPDATE SET task_id = excluded.task_id, title = excluded.title,
            is_done = excluded.is_done, position = excluded.position,
            estimate_minutes = excluded.estimate_minutes, version = excluded.version,
            updated_at = excluded.updated_at, deleted_at = excluded.deleted_at",
        params![
            change.entity_id,
            stored.task_id,
            stored.title,
            stored.is_done,
            stored.position,
            stored.estimate_minutes,
            change.entity_version,
            stored.updated_at,
            stored.deleted_at
        ],
    )?;
    outcome.applied += 1;
    Ok(())
}

fn apply_note_pull(
    transaction: &rusqlite::Transaction<'_>,
    change: &Change,
    outcome: &mut PullOutcome,
) -> StoreResult<()> {
    let local: Option<(i64,)> = transaction
        .query_row(
            "SELECT version FROM notes WHERE id = ?1",
            params![change.entity_id],
            |row| Ok((row.get(0)?,)),
        )
        .optional()?;
    if let Some((version,)) = local
        && version >= change.entity_version
    {
        outcome.skipped_stale += 1;
        return Ok(());
    }
    let payload: serde_json::Value = serde_json::from_str(&change.payload)
        .map_err(|_| StoreError::Validation("pull payload is not JSON"))?;
    if change.operation == "delete" {
        let deleted_at = payload
            .get("deleted_at")
            .or_else(|| payload.get("updated_at"))
            .and_then(|value| value.as_str())
            .unwrap_or_default();
        transaction.execute(
            "INSERT INTO notes(id, title, content, version, created_at, updated_at, deleted_at)
             VALUES (?1, '', '', ?2, ?3, ?3, ?3)
             ON CONFLICT(id) DO UPDATE SET deleted_at = excluded.deleted_at,
                version = excluded.version, updated_at = excluded.updated_at",
            params![change.entity_id, change.entity_version, deleted_at],
        )?;
        outcome.applied += 1;
        return Ok(());
    }
    let stored: StoredNote = serde_json::from_value(payload)
        .map_err(|_| StoreError::Validation("pull payload is not a note"))?;
    let created_at = if stored.created_at.is_empty() {
        stored.updated_at.clone()
    } else {
        stored.created_at.clone()
    };
    transaction.execute(
        "INSERT INTO notes(id, title, content, task_id, version, created_at, updated_at, deleted_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
         ON CONFLICT(id) DO UPDATE SET title = excluded.title, content = excluded.content,
            task_id = excluded.task_id, version = excluded.version,
            updated_at = excluded.updated_at, deleted_at = excluded.deleted_at",
        params![
            change.entity_id,
            stored.title,
            stored.content,
            stored.task_id,
            change.entity_version,
            created_at,
            stored.updated_at,
            stored.deleted_at
        ],
    )?;
    outcome.applied += 1;
    Ok(())
}

fn apply_habit_pull(
    transaction: &rusqlite::Transaction<'_>,
    change: &Change,
    outcome: &mut PullOutcome,
) -> StoreResult<()> {
    let local: Option<(i64,)> = transaction
        .query_row(
            "SELECT version FROM habits WHERE id = ?1",
            params![change.entity_id],
            |row| Ok((row.get(0)?,)),
        )
        .optional()?;
    if let Some((version,)) = local
        && version >= change.entity_version
    {
        outcome.skipped_stale += 1;
        return Ok(());
    }
    let payload: serde_json::Value = serde_json::from_str(&change.payload)
        .map_err(|_| StoreError::Validation("pull payload is not JSON"))?;
    if change.operation == "delete" {
        let updated_at = payload
            .get("updated_at")
            .and_then(|value| value.as_str())
            .unwrap_or_default();
        transaction.execute(
            "UPDATE habits SET deleted_at = COALESCE(?2, deleted_at), version = ?3 WHERE id = ?1",
            params![change.entity_id, updated_at, change.entity_version],
        )?;
        outcome.applied += 1;
        return Ok(());
    }
    let stored: StoredHabit = serde_json::from_value(payload)
        .map_err(|_| StoreError::Validation("pull payload is not a habit"))?;
    let weekdays = stored
        .weekdays
        .as_ref()
        .map(|days| serde_json::to_string(days).unwrap_or_else(|_| "[]".to_string()));
    transaction.execute(
        "INSERT INTO habits(id, title, schedule_type, weekdays, target_quantity, unit,
            time_zone, paused_at, version, updated_at, deleted_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
         ON CONFLICT(id) DO UPDATE SET title = excluded.title,
            schedule_type = excluded.schedule_type, weekdays = excluded.weekdays,
            target_quantity = excluded.target_quantity, unit = excluded.unit,
            time_zone = excluded.time_zone, paused_at = excluded.paused_at,
            version = excluded.version, updated_at = excluded.updated_at,
            deleted_at = excluded.deleted_at",
        params![
            stored.id,
            stored.title,
            stored.schedule_type,
            weekdays,
            stored.target_quantity,
            stored.unit,
            stored.time_zone,
            stored.paused_at,
            change.entity_version,
            stored.updated_at,
            stored.deleted_at
        ],
    )?;
    outcome.applied += 1;
    Ok(())
}

fn apply_habit_log_pull(
    transaction: &rusqlite::Transaction<'_>,
    change: &Change,
    outcome: &mut PullOutcome,
) -> StoreResult<()> {
    if change.operation != "upsert" {
        outcome.skipped_stale += 1;
        return Ok(());
    }
    let local: Option<(i64,)> = transaction
        .query_row(
            "SELECT version FROM habit_logs WHERE id = ?1",
            params![change.entity_id],
            |row| Ok((row.get(0)?,)),
        )
        .optional()?;
    if let Some((version,)) = local
        && version >= change.entity_version
    {
        outcome.skipped_stale += 1;
        return Ok(());
    }
    let payload: serde_json::Value = serde_json::from_str(&change.payload)
        .map_err(|_| StoreError::Validation("pull payload is not JSON"))?;
    let stored: StoredHabitLog = serde_json::from_value(payload)
        .map_err(|_| StoreError::Validation("pull payload is not a habit log"))?;
    transaction.execute(
        "INSERT INTO habit_logs(id, habit_id, log_date, quantity, status, version, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
         ON CONFLICT(id) DO UPDATE SET habit_id = excluded.habit_id,
            log_date = excluded.log_date, quantity = excluded.quantity,
            status = excluded.status, version = excluded.version,
            updated_at = excluded.updated_at",
        params![
            stored.id,
            stored.habit_id,
            stored.log_date,
            stored.quantity,
            stored.status,
            change.entity_version,
            stored.updated_at
        ],
    )?;
    outcome.applied += 1;
    Ok(())
}

fn mutation_exists(connection: &Connection, mutation_id: &str) -> StoreResult<bool> {
    Ok(connection
        .query_row(
            "SELECT 1 FROM outbox WHERE mutation_id = ?1",
            params![mutation_id],
            |_| Ok(()),
        )
        .optional()?
        .is_some())
}

fn valid_habit_icon(value: &str) -> bool {
    let trimmed = value.trim();
    !trimmed.is_empty() && trimmed.chars().count() <= 16
}

fn valid_habit_goal(value: &str) -> bool {
    matches!(value, "once" | "quantity")
}

fn valid_habit_date(value: &str) -> bool {
    if value.len() != 10
        || value.as_bytes()[4] != b'-'
        || value.as_bytes()[7] != b'-'
        || !value
            .as_bytes()
            .iter()
            .enumerate()
            .all(|(index, byte)| index == 4 || index == 7 || byte.is_ascii_digit())
    {
        return false;
    }
    let month: u32 = value[5..7].parse().unwrap_or(0);
    let day: u32 = value[8..10].parse().unwrap_or(0);
    (1..=12).contains(&month) && (1..=31).contains(&day)
}

fn valid_habit_time(value: &str) -> bool {
    let bytes = value.as_bytes();
    if bytes.len() != 5 || bytes[2] != b':' || !value.is_ascii() {
        return false;
    }
    let hour: u32 = value[0..2].parse().unwrap_or(99);
    let minute: u32 = value[3..5].parse().unwrap_or(99);
    hour <= 23 && minute <= 59
}

fn map_habit(row: &rusqlite::Row<'_>) -> rusqlite::Result<StoredHabit> {
    let weekdays: Option<String> = row.get(3)?;
    let auto_log: i64 = row.get(16)?;
    Ok(StoredHabit {
        id: row.get(0)?,
        title: row.get(1)?,
        schedule_type: row.get(2)?,
        weekdays: weekdays.and_then(|value| serde_json::from_str(&value).ok()),
        target_quantity: row.get(4)?,
        unit: row.get(5)?,
        time_zone: row.get(6)?,
        paused_at: row.get(7)?,
        version: row.get(8)?,
        updated_at: row.get(9)?,
        deleted_at: row.get(10)?,
        icon: row.get(11)?,
        goal_type: row.get(12)?,
        start_date: row.get(13)?,
        duration_days: row.get(14)?,
        reminder_time: row.get(15)?,
        auto_log: auto_log != 0,
    })
}

fn map_habit_log(row: &rusqlite::Row<'_>) -> rusqlite::Result<StoredHabitLog> {
    Ok(StoredHabitLog {
        id: row.get(0)?,
        habit_id: row.get(1)?,
        log_date: row.get(2)?,
        quantity: row.get(3)?,
        status: row.get(4)?,
        version: row.get(5)?,
        updated_at: row.get(6)?,
        note: row.get(7)?,
        mood: row.get(8)?,
    })
}

fn valid_tag_color(value: &str) -> bool {
    value.len() == 7
        && value.starts_with('#')
        && value[1..].chars().all(|character| character.is_ascii_hexdigit())
}

fn map_tag(row: &rusqlite::Row<'_>) -> rusqlite::Result<StoredTag> {
    Ok(StoredTag {
        id: row.get(0)?,
        name: row.get(1)?,
        description: row.get(2)?,
        color: row.get(3)?,
        version: row.get(4)?,
        created_at: row.get(5)?,
        updated_at: row.get(6)?,
        deleted_at: row.get(7)?,
    })
}

fn map_step(row: &rusqlite::Row<'_>) -> rusqlite::Result<StoredStep> {
    Ok(StoredStep {
        id: row.get(0)?,
        task_id: row.get(1)?,
        title: row.get(2)?,
        is_done: row.get(3)?,
        position: row.get(4)?,
        estimate_minutes: row.get(5)?,
        reminder_at: row.get(6)?,
        version: row.get(7)?,
        updated_at: row.get(8)?,
        deleted_at: row.get(9)?,
    })
}

fn map_task(row: &rusqlite::Row<'_>) -> rusqlite::Result<StoredTask> {
    Ok(StoredTask {
        id: row.get(0)?,
        list_id: row.get(1)?,
        title: row.get(2)?,
        description: row.get(3)?,
        status: row.get(4)?,
        priority: row.get(5)?,
        all_day: row.get(6)?,
        time_zone: row.get(7)?,
        due_at: row.get(8)?,
        due_local_date: row.get(9)?,
        reminder_at: row.get(10)?,
        version: row.get(11)?,
        updated_at: row.get(12)?,
        deleted_at: row.get(13)?,
        start_at: row.get(14)?,
    })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TaskPayload {
    pub id: String,
    pub list_id: String,
    pub title: String,
    #[serde(default)]
    pub description: String,
    #[serde(default = "default_status")]
    pub status: String,
    #[serde(default)]
    pub priority: i64,
    #[serde(default)]
    pub all_day: bool,
    #[serde(default)]
    pub time_zone: String,
    pub due_at: Option<String>,
    pub due_local_date: Option<String>,
    #[serde(default = "default_version")]
    pub version: i64,
    #[serde(default)]
    pub updated_at: String,
    pub deleted_at: Option<String>,
}

fn default_status() -> String {
    "todo".to_string()
}

fn default_version() -> i64 {
    1
}
