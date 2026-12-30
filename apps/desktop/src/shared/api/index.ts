export interface Task {
  id: string
  listId: string
  title: string
  description: string
  status: 'todo' | 'in_progress' | 'done' | 'archived'
  version: number
  priority: number
  allDay: boolean
  timeZone: string
  startAt: string | null
  dueAt: string | null
  dueLocalDate: string | null
  reminderAt: string | null
}

export type ProjectListLayout = 'list' | 'table' | 'card' | 'calendar'

export interface TaskList {
  id: string
  name: string
  kind: string
  version: number
  description: string
  color: string | null
  icon: string | null
  parentId: string | null
  layout: ProjectListLayout
  sortOrder: number
}

export interface CreateProjectListInput {
  id: string
  name: string
  description?: string
  color?: string | null
  icon?: string | null
  parentId?: string | null
  layout?: ProjectListLayout
  sortOrder?: number
}

export interface UpdateProjectListInput {
  id: string
  expectedVersion: number
  name: string
  description?: string
  color?: string | null
  icon?: string | null
  parentId?: string | null
  layout?: ProjectListLayout
  sortOrder?: number
}

export interface CreateTaskInput {
  id: string
  listId: string
  title: string
  priority?: number
  allDay?: boolean
  startAt?: string | null
  dueAt?: string | null
  dueLocalDate?: string | null
  reminderAt?: string | null
}

export interface TaskUpdate {
  title?: string
  description?: string
  status?: Task['status']
  priority?: number
  listId?: string
  allDay?: boolean
  startAt?: string | null
  dueAt?: string | null
  dueLocalDate?: string | null
  reminderAt?: string | null
}

export interface Step {
  id: string
  taskId: string
  title: string
  isDone: boolean
  position: number
  estimateMinutes: number | null
  reminderAt: string | null
  version: number
}

export interface NewStepInput {
  id: string
  taskId: string
  title: string
  position?: number
  estimateMinutes?: number | null
  reminderAt?: string | null
}

export interface StepUpdate {
  title?: string
  isDone?: boolean
  position?: number
  estimateMinutes?: number | null
  reminderAt?: string | null
}

export interface Tag {
  id: string
  name: string
  description: string
  color: string
  version: number
}

export interface NewTagInput {
  id: string
  name: string
  description: string
  color: string
}

export interface TaskTagSet {
  taskId: string
  tagIds: string[]
}

export interface AuthUser {
  id: string
  email: string
  nickname: string
}

export type SessionStatus = 'signed_in' | 'offline' | 'signed_out'

export interface SessionSnapshot {
  status: SessionStatus
  user: AuthUser | null
}

export interface DeviceSession {
  id: string
  deviceName: string
  platform: string
  version: number
  createdAt: string
  isCurrent: boolean
}

export interface SyncSummary {
  pushed: number
  duplicates: number
  conflicts: string[]
  rejected: number
  pulled: number
  skippedStale: number
  cursor: string | null
}

export interface WorkdayImportItem {
  date: string
  kind: 'holiday' | 'workday'
  note?: string | null
}

export interface WorkdayDay {
  date: string
  kind: 'holiday' | 'workday'
}

export interface NoteAttachment {
  id: string
  noteId: string
  filename: string
  contentType: string
  sizeBytes: number
  createdAt: string
}

export interface Note {
  id: string
  title: string
  content: string
  taskId: string | null
  version: number
  createdAt: string
  updatedAt: string
  /** Local-only directory assignment; null means unfiled. */
  folderId: string | null
  /** Set only for notes currently in the recycle bin. */
  deletedAt?: string | null
}

export interface NoteFolder {
  id: string
  name: string
  parentId: string | null
  sortOrder: number
  createdAt: string
  updatedAt: string
}

export type GoalState = 'active' | 'completed' | 'archived'

export interface Milestone {
  id: string
  goalId: string
  title: string
  dueDate: string | null
  completed: boolean
  position: number
  version: number
  createdAt: string
  updatedAt: string
}

export interface GoalBreakdownSuggestion {
  title: string
  estimateMinutes: number | null
  position: number
}

export interface GoalProgress {
  completedMilestones: number
  totalMilestones: number
  percent: number
}

export interface Goal {
  id: string
  title: string
  description: string
  targetDate: string | null
  status: GoalState
  version: number
  createdAt: string
  updatedAt: string
  progress: GoalProgress
  milestones: Milestone[]
}

export interface FocusPage {
  items: FocusSession[]
  nextCursor: string | null
}

export interface FocusDayStat {
  date: string
  completedSessions: number
  actualSeconds: number
}

export interface FocusStats {
  from: string
  to: string
  timeZone: string
  totalSessions: number
  completedSessions: number
  abandonedSessions: number
  actualSeconds: number
  days: FocusDayStat[]
}

export interface GoalPatch {
  title?: string
  description?: string
  targetDate?: string | null
  status?: GoalState
}

export interface MilestonePatch {
  title?: string
  dueDate?: string | null
  completed?: boolean
  position?: number
}

export type FocusState = 'active' | 'paused' | 'completed' | 'abandoned'

export interface FocusSession {
  id: string
  taskId: string | null
  startedAt: string
  endedAt: string | null
  plannedSeconds: number
  actualSeconds: number
  breakSeconds: number
  state: FocusState
  version: number
  createdAt: string
  updatedAt: string
}

export interface FocusUpdate {
  state: FocusState
  actualSeconds: number
  breakSeconds: number
  endedAt?: string | null
}

export type HabitGoalType = 'once' | 'quantity'

export interface Habit {
  id: string
  title: string
  scheduleType: 'daily' | 'weekly' | 'weekdays'
  weekdays: number[] | null
  targetQuantity: number
  unit: string
  timeZone: string
  pausedAt: string | null
  version: number
  updatedAt: string
  /** Emoji shown in the habit's avatar. */
  icon: string
  goalType: HabitGoalType
  /** First local date (YYYY-MM-DD) the habit is scheduled. */
  startDate: string
  /** Days to keep the habit, counted from startDate; null means forever. */
  durationDays: number | null
  /** Local wall-clock reminder time (HH:MM); null when off. */
  reminderTime: string | null
  /** Whether completing the habit opens the journal dialog. */
  autoLog: boolean
}

export interface HabitLog {
  id: string
  habitId: string
  logDate: string
  quantity: number
  status: 'done' | 'skipped'
  version: number
  updatedAt: string
  note: string
  /** 1..5 mood rating captured in the journal dialog. */
  mood: number | null
}

export interface CreateHabitInput {
  id: string
  title: string
  scheduleType: 'daily' | 'weekly' | 'weekdays'
  weekdays?: number[]
  targetQuantity: number
  unit: string
  timeZone: string
  icon?: string
  goalType?: HabitGoalType
  startDate?: string
  durationDays?: number | null
  reminderTime?: string | null
  autoLog?: boolean
}

export interface HabitPatch {
  title?: string
  scheduleType?: 'daily' | 'weekly' | 'weekdays'
  weekdays?: number[] | null
  targetQuantity?: number
  unit?: string
  paused?: boolean
  icon?: string
  goalType?: HabitGoalType
  startDate?: string
  durationDays?: number | null
  reminderTime?: string | null
  autoLog?: boolean
}

export interface HabitLogJournalInput {
  habitId: string
  logDate: string
  note: string
  mood: number | null
}

export type ConflictStrategy = 'server' | 'retry' | 'overwrite'

export interface ConflictIssue {
  mutationId: string
  entityType: string
  entityId: string
  serverVersion: number
  createdAt: string
}

export interface OutboxIssue {
  mutationId: string
  entityType: string
  entityId: string
  operation: string
  attempts: number
  lastError: string | null
}

export interface SyncInput {
  baseUrl: string
  deviceId: string
}

/** The shell boundary: the UI only talks to this interface, never to SQLite or HTTP directly. */
export interface DesktopBridge {
  listTasks(listId: string): Promise<Task[]>
  listAllTasks(): Promise<Task[]>
  listTaskLists(): Promise<TaskList[]>
  createProjectList(input: CreateProjectListInput): Promise<TaskList>
  updateProjectList(input: UpdateProjectListInput): Promise<TaskList>
  deleteProjectList(id: string, expectedVersion: number): Promise<void>
  updateTaskStatus(id: string, expectedVersion: number, status: Task['status']): Promise<Task>
  updateTask(id: string, expectedVersion: number, patch: TaskUpdate): Promise<Task>
  deleteTask(id: string, expectedVersion: number): Promise<void>
  createTask(input: CreateTaskInput): Promise<Task>
  listSteps(taskId: string): Promise<Step[]>
  createStep(input: NewStepInput): Promise<Step>
  updateStep(id: string, expectedVersion: number, patch: StepUpdate): Promise<Step>
  deleteStep(id: string, expectedVersion: number): Promise<void>
  listTags(): Promise<Tag[]>
  createTag(input: NewTagInput): Promise<Tag>
  listTaskTags(): Promise<TaskTagSet[]>
  setTaskTags(taskId: string, tagIds: string[]): Promise<void>
  requestRegisterCode(baseUrl: string, email: string, deviceId: string): Promise<string>
  registerAccount(
    baseUrl: string,
    nickname: string,
    email: string,
    password: string,
    code: string,
    deviceId: string
  ): Promise<AuthUser>
  requestPasswordResetCode(baseUrl: string, email: string, deviceId: string): Promise<string>
  resetPassword(
    baseUrl: string,
    email: string,
    password: string,
    code: string,
    deviceId: string
  ): Promise<AuthUser>
  changePassword(
    baseUrl: string,
    currentPassword: string,
    newPassword: string,
    deviceId: string
  ): Promise<AuthUser>
  requestEmailChangeCode(
    baseUrl: string,
    newEmail: string,
    currentPassword: string,
    deviceId: string
  ): Promise<string>
  changeEmail(
    baseUrl: string,
    newEmail: string,
    currentPassword: string,
    code: string,
    deviceId: string
  ): Promise<AuthUser>
  requestLoginCode(baseUrl: string, email: string, deviceId: string): Promise<string>
  loginWithPassword(
    baseUrl: string,
    email: string,
    password: string,
    deviceName: string,
    deviceId: string
  ): Promise<SessionSnapshot>
  loginWithCode(
    baseUrl: string,
    email: string,
    code: string,
    deviceName: string,
    deviceId: string
  ): Promise<SessionSnapshot>
  restoreSession(baseUrl: string): Promise<SessionSnapshot>
  sessionSnapshot(): Promise<SessionSnapshot>
  accountProfile(): Promise<AuthUser | null>
  listDevices(baseUrl: string): Promise<DeviceSession[]>
  revokeDevice(baseUrl: string, deviceId: string, expectedVersion: number): Promise<void>
  signOut(baseUrl: string, online: boolean): Promise<void>
  runSync(input: SyncInput): Promise<SyncSummary>
  listHabits(): Promise<Habit[]>
  createHabit(input: CreateHabitInput): Promise<Habit>
  updateHabit(habitId: string, patch: HabitPatch): Promise<Habit>
  deleteHabit(habitId: string, expectedVersion: number): Promise<void>
  listHabitLogs(habitId: string, from: string, to: string): Promise<HabitLog[]>
  updateHabitLogJournal(input: HabitLogJournalInput): Promise<HabitLog>
  outboxStatus(): Promise<{ pending: number; failed: number }>
  outboxIssues(): Promise<OutboxIssue[]>
  discardMutation(mutationId: string): Promise<boolean>
  listConflicts(): Promise<ConflictIssue[]>
  resolveConflict(mutationId: string, strategy: ConflictStrategy): Promise<boolean>
  exportConflicts(): Promise<string>
  focusList(
    baseUrl: string,
    limit?: number,
    taskId?: string | null
  ): Promise<FocusSession[]>
  focusStart(baseUrl: string, plannedSeconds: number, taskId?: string | null): Promise<FocusSession>
  focusUpdate(
    baseUrl: string,
    sessionId: string,
    expectedVersion: number,
    update: FocusUpdate
  ): Promise<FocusSession>
  goalList(baseUrl: string): Promise<Goal[]>
  goalCreate(
    baseUrl: string,
    input: { title: string; description?: string; targetDate?: string | null }
  ): Promise<Goal>
  goalUpdate(
    baseUrl: string,
    goalId: string,
    expectedVersion: number,
    patch: GoalPatch
  ): Promise<Goal>
  goalAddMilestone(
    baseUrl: string,
    goalId: string,
    input: { title: string; dueDate?: string | null }
  ): Promise<Milestone>
  goalUpdateMilestone(
    baseUrl: string,
    goalId: string,
    milestoneId: string,
    expectedVersion: number,
    patch: MilestonePatch
  ): Promise<Milestone>
  goalBreakdownPreview(
    baseUrl: string,
    goalId: string,
    guidance?: string
  ): Promise<GoalBreakdownSuggestion[]>
  goalDeleteMilestone(
    baseUrl: string,
    goalId: string,
    milestoneId: string,
    expectedVersion: number
  ): Promise<void>
  goalDelete(
    baseUrl: string,
    goalId: string,
    expectedVersion: number
  ): Promise<void>
  goalReorderMilestones(
    baseUrl: string,
    goalId: string,
    expectedVersion: number,
    milestoneIds: string[]
  ): Promise<Goal>
  focusStats(
    baseUrl: string,
    from: string,
    to: string,
    timeZone: string
  ): Promise<FocusStats>
  focusPage(
    baseUrl: string,
    input?: { limit?: number; taskId?: string | null; cursor?: string | null }
  ): Promise<FocusPage>
  saveFocusReport(filename: string, content: string): Promise<string>
  saveFocusReportAs(filename: string, content: string): Promise<string | null>
  noteList(
    baseUrl: string,
    input?: { query?: string; taskId?: string | null; limit?: number }
  ): Promise<Note[]>
  noteCreate(
    baseUrl: string,
    input: { title?: string; content: string; taskId?: string | null; folderId?: string | null }
  ): Promise<Note>
  noteUpdate(
    baseUrl: string,
    noteId: string,
    expectedVersion: number,
    patch: { title?: string; content?: string }
  ): Promise<Note>
  noteDelete(
    baseUrl: string,
    noteId: string,
    expectedVersion: number
  ): Promise<void>
  noteTrash(): Promise<Note[]>
  noteRestore(noteId: string): Promise<Note>
  notePurge(noteId: string, expectedVersion: number): Promise<void>
  noteEmptyTrash(): Promise<void>
  listNoteFolders(): Promise<NoteFolder[]>
  createNoteFolder(input: {
    id: string
    name: string
    parentId: string | null
  }): Promise<NoteFolder>
  renameNoteFolder(id: string, name: string): Promise<NoteFolder>
  deleteNoteFolder(id: string): Promise<void>
  moveNoteToFolder(noteId: string, folderId: string | null): Promise<void>
  noteAttachmentList(
    baseUrl: string,
    noteId: string
  ): Promise<NoteAttachment[]>
  noteAttachmentBytes(
    baseUrl: string,
    noteId: string,
    attachmentId: string
  ): Promise<number[]>
  noteAttachmentOpen(
    baseUrl: string,
    noteId: string,
    attachmentId: string
  ): Promise<string>
  noteAttachmentUpload(
    baseUrl: string,
    noteId: string,
    path: string
  ): Promise<NoteAttachment>
  noteAttachmentDownload(
    baseUrl: string,
    noteId: string,
    attachmentId: string
  ): Promise<string | null>
  noteAttachmentDelete(
    baseUrl: string,
    noteId: string,
    attachmentId: string
  ): Promise<void>
  pickNoteAttachment(): Promise<string | null>
  workdayDays(
    baseUrl: string,
    from: string,
    to: string,
    jurisdiction?: string
  ): Promise<WorkdayDay[]>
  workdayOverrideSet(
    baseUrl: string,
    date: string,
    kind: 'holiday' | 'workday',
    jurisdiction?: string
  ): Promise<void>
  workdayOverrideClear(
    baseUrl: string,
    date: string,
    jurisdiction?: string
  ): Promise<void>
  workdayImport(
    baseUrl: string,
    items: WorkdayImportItem[],
    jurisdiction?: string
  ): Promise<void>
  upsertHabitLog(input: { habitId: string; logDate: string; quantity: number; status: 'done' | 'skipped' }): Promise<HabitLog>
}

/** Deterministic in-memory bridge for `vite dev` in a browser and unit tests. */
export class MemoryBridge implements DesktopBridge {
  private readonly tasks = new Map<string, Task>()
  private readonly lists = new Map<string, TaskList>([
    [
      'list-inbox',
      {
        id: 'list-inbox',
        name: '收集箱',
        kind: 'inbox',
        version: 1,
        description: '',
        color: null,
        icon: null,
        parentId: null,
        layout: 'list',
        sortOrder: 0
      }
    ]
  ])
  private readonly steps = new Map<string, Step>()
  private readonly tags = new Map<string, Tag>()
  private readonly taskTags = new Map<string, Set<string>>()
  private signedIn = false
  private password = 'memory-password'
  private account: AuthUser | null = null
  private devices: DeviceSession[] = [
    {
      id: 'memory-device',
      deviceName: 'Memory device',
      platform: 'windows',
      version: 1,
      createdAt: '2026-12-26T00:00:00Z',
      isCurrent: true
    }
  ]
  syncCalls = 0

  async listTasks(listId: string): Promise<Task[]> {
    return [...this.tasks.values()]
      .filter((task) => task.listId === listId)
      .sort((left, right) => left.title.localeCompare(right.title))
  }

  async listAllTasks(): Promise<Task[]> {
    return [...this.tasks.values()].sort((left, right) => {
      if (left.priority !== right.priority) return right.priority - left.priority
      return left.title.localeCompare(right.title)
    })
  }

  async listTaskLists(): Promise<TaskList[]> {
    const known = new Map(this.lists)
    for (const task of this.tasks.values()) {
      if (!known.has(task.listId)) {
        known.set(task.listId, {
          id: task.listId,
          name: task.listId,
          kind: 'custom',
          version: 1,
          description: '',
          color: null,
          icon: null,
          parentId: null,
          layout: 'list',
          sortOrder: 0
        })
      }
    }
    return [...known.values()]
  }

  async createProjectList(input: CreateProjectListInput): Promise<TaskList> {
    if (input.id.trim() === '' || input.id === 'list-inbox') throw new Error('INVALID_LIST')
    const name = input.name.trim()
    if (name.length === 0 || name.length > 120) throw new Error('INVALID_LIST')
    const description = (input.description ?? '').trim()
    if (description.length > 2000) throw new Error('INVALID_LIST')
    const color = input.color?.trim() || null
    if (color !== null && !/^#[0-9a-fA-F]{6}$/.test(color)) throw new Error('INVALID_LIST')
    const icon = input.icon?.trim() || null
    const layout = input.layout ?? 'list'
    if (!['list', 'table', 'card', 'calendar'].includes(layout)) throw new Error('INVALID_LIST')
    const sortOrder = input.sortOrder ?? 0
    if (!Number.isFinite(sortOrder)) throw new Error('INVALID_LIST')
    const parentId = input.parentId?.trim() || null
    if (parentId !== null) {
      const parent = this.lists.get(parentId)
      if (!parent || parent.kind !== 'custom' || parent.parentId !== null) {
        throw new Error('INVALID_LIST_PARENT')
      }
    }
    if (this.lists.has(input.id)) throw new Error('LIST_ID_CONFLICT')
    const list: TaskList = {
      id: input.id,
      name,
      kind: 'custom',
      version: 1,
      description,
      color,
      icon,
      parentId,
      layout,
      sortOrder
    }
    this.lists.set(list.id, list)
    return list
  }

  async updateProjectList(input: UpdateProjectListInput): Promise<TaskList> {
    const current = this.lists.get(input.id)
    if (!current || current.kind !== 'custom') throw new Error('LIST_NOT_FOUND')
    if (current.version !== input.expectedVersion) throw new Error('VERSION_CONFLICT')
    const name = input.name.trim()
    if (name.length === 0 || name.length > 120) throw new Error('INVALID_LIST')
    const description = (input.description ?? '').trim()
    if (description.length > 2000) throw new Error('INVALID_LIST')
    const color = input.color?.trim() || null
    if (color !== null && !/^#[0-9a-fA-F]{6}$/.test(color)) throw new Error('INVALID_LIST')
    const icon = input.icon?.trim() || null
    const layout = input.layout ?? 'list'
    if (!['list', 'table', 'card', 'calendar'].includes(layout)) throw new Error('INVALID_LIST')
    const sortOrder = input.sortOrder ?? current.sortOrder
    if (!Number.isFinite(sortOrder)) throw new Error('INVALID_LIST')
    const parentId = input.parentId?.trim() || null
    if (parentId !== null) {
      const parent = this.lists.get(parentId)
      if (!parent || parent.kind !== 'custom' || parent.parentId !== null) {
        throw new Error('INVALID_LIST_PARENT')
      }
      if ([...this.lists.values()].some((list) => list.parentId === input.id)) {
        throw new Error('LIST_HAS_CHILDREN')
      }
    }
    const next: TaskList = {
      ...current,
      name,
      description,
      color,
      icon,
      parentId,
      layout,
      sortOrder,
      version: current.version + 1
    }
    this.lists.set(next.id, next)
    return next
  }

  async deleteProjectList(id: string, expectedVersion: number): Promise<void> {
    const current = this.lists.get(id)
    if (!current || current.kind !== 'custom') throw new Error('LIST_NOT_FOUND')
    if (current.version !== expectedVersion) throw new Error('VERSION_CONFLICT')
    if ([...this.tasks.values()].some((task) => task.listId === id && task.status !== 'archived')) {
      throw new Error('LIST_NOT_EMPTY')
    }
    if ([...this.lists.values()].some((list) => list.parentId === id)) {
      throw new Error('LIST_HAS_CHILDREN')
    }
    this.lists.delete(id)
  }

  async updateTaskStatus(id: string, expectedVersion: number, status: Task['status']): Promise<Task> {
    return this.updateTask(id, expectedVersion, { status })
  }

  async updateTask(id: string, expectedVersion: number, patch: TaskUpdate): Promise<Task> {
    const current = this.tasks.get(id)
    if (!current) throw new Error('NOT_FOUND')
    if (current.version !== expectedVersion) throw new Error('VERSION_CONFLICT')
    const next: Task = { ...current, version: current.version + 1 }
    if (patch.title !== undefined) {
      const title = patch.title.trim()
      if (title.length === 0 || title.length > 500) throw new Error('INVALID_TITLE')
      next.title = title
    }
    if (patch.status !== undefined) {
      if (patch.status !== 'todo' && patch.status !== 'in_progress' && patch.status !== 'done' && patch.status !== 'archived') {
        throw new Error('INVALID_STATUS')
      }
      next.status = patch.status
    }
    if (patch.description !== undefined) {
      const description = patch.description
      if (description.length > 20000) throw new Error('INVALID_DESCRIPTION')
      next.description = description
    }
    if (patch.priority !== undefined) {
      if (!Number.isInteger(patch.priority) || patch.priority < 0 || patch.priority > 4) {
        throw new Error('INVALID_PRIORITY')
      }
      next.priority = patch.priority
    }
    if (patch.listId !== undefined) {
      if (!this.lists.has(patch.listId)) throw new Error('INVALID_LIST')
      next.listId = patch.listId
    }
    if (patch.allDay !== undefined) next.allDay = patch.allDay
    if (patch.startAt !== undefined) next.startAt = patch.startAt
    if (patch.dueAt !== undefined) {
      if (patch.dueAt !== null && Number.isNaN(Date.parse(patch.dueAt))) {
        throw new Error('INVALID_DATE')
      }
      next.dueAt = patch.dueAt
      if (patch.dueAt !== null) {
        next.dueLocalDate = null
        next.allDay = false
      }
    }
    if (patch.dueLocalDate !== undefined) {
      if (patch.dueLocalDate !== null && !/^\d{4}-\d{2}-\d{2}$/.test(patch.dueLocalDate)) {
        throw new Error('INVALID_DATE')
      }
      next.dueLocalDate = patch.dueLocalDate
      if (patch.dueLocalDate !== null) {
        next.dueAt = null
        next.startAt = null
        next.allDay = true
      }
    }
    if (patch.reminderAt !== undefined) {
      if (patch.reminderAt !== null && Number.isNaN(Date.parse(patch.reminderAt))) {
        throw new Error('INVALID_REMINDER')
      }
      next.reminderAt = patch.reminderAt
    }
    this.tasks.set(id, next)
    return next
  }

  async deleteTask(id: string, expectedVersion: number): Promise<void> {
    const current = this.tasks.get(id)
    if (!current) throw new Error('NOT_FOUND')
    if (current.version !== expectedVersion) throw new Error('VERSION_CONFLICT')
    this.tasks.delete(id)
  }

  async createTask(input: CreateTaskInput): Promise<Task> {
    const title = input.title.trim()
    if (title.length === 0 || title.length > 500) {
      throw new Error('INVALID_TITLE')
    }
    if (this.tasks.has(input.id)) {
      return this.tasks.get(input.id)!
    }
    const priority = input.priority ?? 0
    if (!Number.isInteger(priority) || priority < 0 || priority > 4) {
      throw new Error('INVALID_PRIORITY')
    }
    const dueLocalDate = input.dueLocalDate ?? null
    const dueAt = input.dueAt ?? null
    const startAt = input.startAt ?? null
    if (dueAt !== null && Number.isNaN(Date.parse(dueAt))) throw new Error('INVALID_DATE')
    if (startAt !== null && Number.isNaN(Date.parse(startAt))) throw new Error('INVALID_DATE')
    if (dueLocalDate !== null && !/^\d{4}-\d{2}-\d{2}$/.test(dueLocalDate)) {
      throw new Error('INVALID_DATE')
    }
    const reminderAt = input.reminderAt ?? null
    if (reminderAt !== null && Number.isNaN(Date.parse(reminderAt))) {
      throw new Error('INVALID_REMINDER')
    }
    if (input.allDay === true && dueLocalDate === null) throw new Error('INVALID_DATE')
    const task: Task = {
      id: input.id,
      listId: input.listId,
      title,
      description: '',
      status: 'todo',
      version: 1,
      priority,
      allDay: input.allDay ?? (dueAt === null && dueLocalDate !== null),
      timeZone: 'Asia/Shanghai',
      startAt,
      dueAt,
      dueLocalDate: dueAt !== null ? null : dueLocalDate,
      reminderAt
    }
    this.tasks.set(task.id, task)
    return task
  }

  async listSteps(taskId: string): Promise<Step[]> {
    return [...this.steps.values()]
      .filter((step) => step.taskId === taskId)
      .sort((left, right) => left.position - right.position || left.title.localeCompare(right.title, 'zh'))
  }

  async createStep(input: NewStepInput): Promise<Step> {
    const title = input.title.trim()
    if (title.length === 0 || title.length > 500) throw new Error('INVALID_STEP')
    if (input.position !== undefined && (!Number.isFinite(input.position) || input.position < 0)) {
      throw new Error('INVALID_STEP')
    }
    if (input.estimateMinutes != null && (input.estimateMinutes < 1 || input.estimateMinutes > 1440)) {
      throw new Error('INVALID_STEP')
    }
    if (this.steps.has(input.id)) return this.steps.get(input.id)!
    const step: Step = {
      id: input.id,
      taskId: input.taskId,
      title,
      isDone: false,
      position: input.position ?? 0,
      estimateMinutes: input.estimateMinutes ?? null,
      reminderAt: input.reminderAt ?? null,
      version: 1
    }
    this.steps.set(step.id, step)
    return step
  }

  async updateStep(id: string, expectedVersion: number, patch: StepUpdate): Promise<Step> {
    const current = this.steps.get(id)
    if (!current) throw new Error('STEP_NOT_FOUND')
    if (current.version !== expectedVersion) throw new Error('VERSION_CONFLICT')
    const next: Step = { ...current, version: current.version + 1 }
    if (patch.title !== undefined) {
      const title = patch.title.trim()
      if (title.length === 0 || title.length > 500) throw new Error('INVALID_STEP')
      next.title = title
    }
    if (patch.isDone !== undefined) next.isDone = patch.isDone
    if (patch.position !== undefined) {
      if (!Number.isFinite(patch.position) || patch.position < 0) throw new Error('INVALID_STEP')
      next.position = patch.position
    }
    if (patch.estimateMinutes !== undefined) {
      if (patch.estimateMinutes !== null &&
          (patch.estimateMinutes < 1 || patch.estimateMinutes > 1440)) {
        throw new Error('INVALID_STEP')
      }
      next.estimateMinutes = patch.estimateMinutes
    }
    if (patch.reminderAt !== undefined) {
      if (patch.reminderAt !== null && Number.isNaN(Date.parse(patch.reminderAt))) {
        throw new Error('INVALID_REMINDER')
      }
      next.reminderAt = patch.reminderAt
    }
    this.steps.set(id, next)
    return next
  }

  async deleteStep(id: string, expectedVersion: number): Promise<void> {
    const current = this.steps.get(id)
    if (!current) throw new Error('STEP_NOT_FOUND')
    if (current.version !== expectedVersion) throw new Error('VERSION_CONFLICT')
    this.steps.delete(id)
  }

  async listTags(): Promise<Tag[]> {
    return [...this.tags.values()].sort((left, right) =>
      left.name.localeCompare(right.name, 'zh')
    )
  }

  async createTag(input: NewTagInput): Promise<Tag> {
    const name = input.name.trim()
    const description = input.description.trim()
    if (name.length === 0 || name.length > 60) throw new Error('INVALID_TAG')
    if (description.length > 2000) throw new Error('INVALID_TAG')
    if (!/^#[0-9a-fA-F]{6}$/.test(input.color)) throw new Error('INVALID_TAG')
    if (this.tags.has(input.id)) throw new Error('TAG_ID_CONFLICT')
    if ([...this.tags.values()].some((tag) => tag.name.toLowerCase() === name.toLowerCase())) {
      throw new Error('TAG_NAME_CONFLICT')
    }
    const tag: Tag = {
      id: input.id,
      name,
      description,
      color: input.color.toUpperCase(),
      version: 1
    }
    this.tags.set(tag.id, tag)
    return tag
  }

  async listTaskTags(): Promise<TaskTagSet[]> {
    return [...this.taskTags.entries()].map(([taskId, tagIds]) => ({
      taskId,
      tagIds: [...tagIds].sort()
    }))
  }

  async setTaskTags(taskId: string, tagIds: string[]): Promise<void> {
    if (!this.tasks.has(taskId)) throw new Error('NOT_FOUND')
    for (const tagId of tagIds) {
      if (!this.tags.has(tagId)) throw new Error('INVALID_TAG')
    }
    this.taskTags.set(taskId, new Set(tagIds))
  }

  async requestRegisterCode(_baseUrl: string, _email: string, _deviceId: string): Promise<string> {
    return new Date(Date.now() + 10 * 60_000).toISOString()
  }

  async registerAccount(
    _baseUrl: string,
    nickname: string,
    email: string,
    _password: string,
    code: string,
    _deviceId: string
  ): Promise<AuthUser> {
    if (code !== '123456') throw new Error('401:INVALID_CODE')
    return { id: 'memory-user', email: email.trim().toLowerCase(), nickname: nickname.trim() }
  }

  async requestPasswordResetCode(
    _baseUrl: string,
    _email: string,
    _deviceId: string
  ): Promise<string> {
    return new Date(Date.now() + 10 * 60_000).toISOString()
  }

  async resetPassword(
    _baseUrl: string,
    email: string,
    _password: string,
    code: string,
    _deviceId: string
  ): Promise<AuthUser> {
    if (code !== '123456') throw new Error('401:INVALID_CODE')
    const normalized = email.trim().toLowerCase()
    this.password = _password
    if (this.account?.email === normalized) this.signedIn = false
    this.account = {
      id: this.account?.email === normalized ? this.account.id : 'memory-user',
      email: normalized,
      nickname: this.account?.email === normalized ? this.account.nickname : 'Memory User'
    }
    return { ...this.account }
  }

  async changePassword(
    _baseUrl: string,
    currentPassword: string,
    newPassword: string,
    _deviceId: string
  ): Promise<AuthUser> {
    if (!this.account || !this.signedIn) throw new Error('401:UNAUTHORIZED')
    if (currentPassword !== this.password) throw new Error('401:INVALID_CURRENT_PASSWORD')
    if (Array.from(newPassword).length < 12) throw new Error('422:INVALID_PASSWORD_CHANGE')
    this.password = newPassword
    this.devices = this.devices.filter((device) => device.isCurrent)
    return { ...this.account }
  }

  async requestEmailChangeCode(
    _baseUrl: string,
    _newEmail: string,
    currentPassword: string,
    _deviceId: string
  ): Promise<string> {
    if (!this.account || !this.signedIn) throw new Error('401:UNAUTHORIZED')
    if (currentPassword !== this.password) throw new Error('401:INVALID_CURRENT_PASSWORD')
    return new Date(Date.now() + 10 * 60_000).toISOString()
  }

  async changeEmail(
    _baseUrl: string,
    newEmail: string,
    currentPassword: string,
    code: string,
    _deviceId: string
  ): Promise<AuthUser> {
    if (!this.account || !this.signedIn) throw new Error('401:UNAUTHORIZED')
    if (currentPassword !== this.password) throw new Error('401:INVALID_CURRENT_PASSWORD')
    if (code !== '123456') throw new Error('401:INVALID_CODE')
    const normalized = newEmail.trim().toLowerCase()
    if (normalized.length < 3 || !normalized.includes('@')) throw new Error('422:INVALID_EMAIL_CHANGE')
    this.account = { ...this.account, email: normalized }
    this.devices = this.devices.filter((device) => device.isCurrent)
    return { ...this.account }
  }

  async requestLoginCode(_baseUrl: string, _email: string, _deviceId: string): Promise<string> {
    return new Date(Date.now() + 10 * 60_000).toISOString()
  }

  async loginWithPassword(
    _baseUrl: string,
    email: string,
    password: string,
    _deviceName: string,
    _deviceId: string
  ): Promise<SessionSnapshot> {
    if (password !== this.password) throw new Error('401:INVALID_CREDENTIALS')
    this.account = { id: 'memory-user', email: email.trim().toLowerCase(), nickname: 'Memory User' }
    this.signedIn = true
    return { status: 'signed_in', user: this.account }
  }

  async loginWithCode(
    _baseUrl: string,
    email: string,
    code: string,
    _deviceName: string,
    _deviceId: string
  ): Promise<SessionSnapshot> {
    if (code !== '123456') throw new Error('401:INVALID_CODE')
    this.account = { id: 'memory-user', email: email.trim().toLowerCase(), nickname: 'Memory User' }
    this.signedIn = true
    return { status: 'signed_in', user: this.account }
  }

  async restoreSession(_baseUrl: string): Promise<SessionSnapshot> {
    if (!this.signedIn || !this.account) {
      throw new Error('NO_SESSION')
    }
    return { status: 'signed_in', user: this.account }
  }

  async sessionSnapshot(): Promise<SessionSnapshot> {
    if (!this.signedIn || !this.account) return { status: 'signed_out', user: null }
    return { status: 'signed_in', user: this.account }
  }

  async accountProfile(): Promise<AuthUser | null> {
    return this.account
  }

  async listDevices(_baseUrl: string): Promise<DeviceSession[]> {
    return this.signedIn ? this.devices.map((device) => ({ ...device })) : []
  }

  async revokeDevice(
    _baseUrl: string,
    deviceId: string,
    expectedVersion: number
  ): Promise<void> {
    const target = this.devices.find((device) => device.id === deviceId)
    if (!target) throw new Error('404:DEVICE_NOT_FOUND')
    if (target.version !== expectedVersion) throw new Error('409:VERSION_CONFLICT')
    this.devices = this.devices.filter((device) => device.id !== deviceId)
    if (target.isCurrent) this.signedIn = false
  }

  async signOut(_baseUrl: string, _online: boolean): Promise<void> {
    this.signedIn = false
  }

  async runSync(_input: SyncInput): Promise<SyncSummary> {
    this.syncCalls += 1
    return {
      pushed: 0,
      duplicates: 0,
      conflicts: [],
      rejected: 0,
      pulled: 0,
      skippedStale: 0,
      cursor: null
    }
  }

  private readonly habits = new Map<string, Habit>()
  private readonly habitLogs = new Map<string, HabitLog>()

  async listHabits(): Promise<Habit[]> {
    return [...this.habits.values()].sort((left, right) => left.title.localeCompare(right.title))
  }

  async createHabit(input: CreateHabitInput): Promise<Habit> {
    const title = input.title.trim()
    if (title.length === 0 || title.length > 200) throw new Error('INVALID_HABIT')
    if (this.habits.has(input.id)) return this.habits.get(input.id)!
    const habit: Habit = {
      id: input.id,
      title,
      scheduleType: input.scheduleType,
      weekdays: input.scheduleType === 'weekly' ? input.weekdays ?? null : null,
      targetQuantity: Math.min(1000, Math.max(1, Math.round(input.targetQuantity))),
      unit: input.unit.trim() || 'count',
      timeZone: input.timeZone,
      pausedAt: null,
      version: 1,
      updatedAt: new Date().toISOString(),
      icon: input.icon ?? '😊',
      goalType: input.goalType ?? 'once',
      startDate: input.startDate ?? new Date().toISOString().slice(0, 10),
      durationDays: input.durationDays ?? null,
      reminderTime: input.reminderTime ?? null,
      autoLog: input.autoLog ?? true
    }
    this.habits.set(habit.id, habit)
    return habit
  }

  async updateHabit(habitId: string, patch: HabitPatch): Promise<Habit> {
    const habit = this.habits.get(habitId)
    if (!habit) throw new Error('HABIT_NOT_FOUND')
    const scheduleType = patch.scheduleType ?? habit.scheduleType
    const updated: Habit = {
      ...habit,
      title: patch.title?.trim() ?? habit.title,
      scheduleType,
      weekdays:
        scheduleType === 'weekly'
          ? patch.weekdays ?? habit.weekdays
          : patch.scheduleType
            ? null
            : habit.weekdays,
      targetQuantity: patch.targetQuantity ?? habit.targetQuantity,
      unit: patch.unit?.trim() ?? habit.unit,
      pausedAt:
        patch.paused === true
          ? habit.pausedAt ?? new Date().toISOString()
          : patch.paused === false
            ? null
            : habit.pausedAt,
      icon: patch.icon ?? habit.icon,
      goalType: patch.goalType ?? habit.goalType,
      startDate: patch.startDate ?? habit.startDate,
      durationDays:
        patch.durationDays === undefined ? habit.durationDays : patch.durationDays,
      reminderTime:
        patch.reminderTime === undefined ? habit.reminderTime : patch.reminderTime,
      autoLog: patch.autoLog ?? habit.autoLog,
      version: habit.version + 1,
      updatedAt: new Date().toISOString()
    }
    if (updated.title.length === 0 || updated.title.length > 200) throw new Error('INVALID_HABIT')
    this.habits.set(habitId, updated)
    return updated
  }

  async deleteHabit(habitId: string, expectedVersion: number): Promise<void> {
    const habit = this.habits.get(habitId)
    if (!habit) throw new Error('HABIT_NOT_FOUND')
    if (habit.version !== expectedVersion) throw new Error('VERSION_CONFLICT')
    this.habits.delete(habitId)
    for (const key of [...this.habitLogs.keys()]) {
      if (key.startsWith(habitId + ':')) this.habitLogs.delete(key)
    }
  }

  private readonly focusSessions = new Map<string, FocusSession>()

  async focusList(
    _baseUrl: string,
    limit = 20,
    taskId: string | null = null
  ): Promise<FocusSession[]> {
    return [...this.focusSessions.values()]
      .filter((session) => taskId === null || session.taskId === taskId)
      .sort((left, right) => right.startedAt.localeCompare(left.startedAt))
      .slice(0, limit)
  }

  async focusStart(
    _baseUrl: string,
    plannedSeconds: number,
    taskId: string | null = null
  ): Promise<FocusSession> {
    if ([...this.focusSessions.values()].some((session) => session.state === 'active' || session.state === 'paused')) {
      throw new Error('409:FOCUS_SESSION_ACTIVE')
    }
    if (plannedSeconds < 60 || plannedSeconds > 86400) throw new Error('422:INVALID_FOCUS_SESSION')
    const now = new Date().toISOString()
    const session: FocusSession = {
      id: crypto.randomUUID(),
      taskId,
      startedAt: now,
      endedAt: null,
      plannedSeconds,
      actualSeconds: 0,
      breakSeconds: 0,
      state: 'active',
      version: 1,
      createdAt: now,
      updatedAt: now
    }
    this.focusSessions.set(session.id, session)
    return session
  }

  async focusUpdate(
    _baseUrl: string,
    sessionId: string,
    expectedVersion: number,
    update: FocusUpdate
  ): Promise<FocusSession> {
    const session = this.focusSessions.get(sessionId)
    if (!session) throw new Error('404:FOCUS_SESSION_NOT_FOUND')
    if (session.version !== expectedVersion) throw new Error('409:VERSION_CONFLICT')
    if (session.state === 'completed' || session.state === 'abandoned') {
      throw new Error('409:FOCUS_SESSION_FINISHED')
    }
    const allowed: Record<string, FocusState[]> = {
      active: ['paused', 'completed', 'abandoned'],
      paused: ['active', 'completed', 'abandoned']
    }
    if (!allowed[session.state]?.includes(update.state)) throw new Error('422:INVALID_FOCUS_TRANSITION')
    const terminal = update.state === 'completed' || update.state === 'abandoned'
    const updated: FocusSession = {
      ...session,
      state: update.state,
      actualSeconds: update.actualSeconds,
      breakSeconds: update.breakSeconds,
      endedAt: terminal ? update.endedAt ?? new Date().toISOString() : null,
      version: session.version + 1,
      updatedAt: new Date().toISOString()
    }
    this.focusSessions.set(sessionId, updated)
    return updated
  }

  private readonly goals = new Map<string, Goal>()

  private static refreshProgress(goal: Goal): void {
    const completed = goal.milestones.filter((milestone) => milestone.completed).length
    const total = goal.milestones.length
    goal.progress = {
      completedMilestones: completed,
      totalMilestones: total,
      percent: total === 0 ? 0 : Math.floor((completed * 100) / total)
    }
  }

  async goalList(_baseUrl: string): Promise<Goal[]> {
    return [...this.goals.values()].map((goal) => ({
      ...goal,
      milestones: [...goal.milestones].sort((left, right) => left.position - right.position)
    }))
  }

  async goalCreate(
    _baseUrl: string,
    input: { title: string; description?: string; targetDate?: string | null }
  ): Promise<Goal> {
    const title = input.title.trim()
    if (title.length === 0 || title.length > 200) throw new Error('422:INVALID_GOAL')
    const now = new Date().toISOString()
    const goal: Goal = {
      id: crypto.randomUUID(),
      title,
      description: input.description ?? '',
      targetDate: input.targetDate ?? null,
      status: 'active',
      version: 1,
      createdAt: now,
      updatedAt: now,
      progress: { completedMilestones: 0, totalMilestones: 0, percent: 0 },
      milestones: []
    }
    this.goals.set(goal.id, goal)
    return goal
  }

  async goalUpdate(
    _baseUrl: string,
    goalId: string,
    expectedVersion: number,
    patch: GoalPatch
  ): Promise<Goal> {
    const goal = this.goals.get(goalId)
    if (!goal) throw new Error('404:GOAL_NOT_FOUND')
    if (goal.version !== expectedVersion) throw new Error('409:VERSION_CONFLICT')
    if (patch.title !== undefined && (patch.title.trim().length === 0 || patch.title.length > 200)) {
      throw new Error('422:INVALID_GOAL')
    }
    goal.title = patch.title?.trim() ?? goal.title
    goal.description = patch.description ?? goal.description
    goal.targetDate = patch.targetDate === undefined ? goal.targetDate : patch.targetDate
    goal.status = patch.status ?? goal.status
    goal.version += 1
    goal.updatedAt = new Date().toISOString()
    return goal
  }

  async goalAddMilestone(
    _baseUrl: string,
    goalId: string,
    input: { title: string; dueDate?: string | null }
  ): Promise<Milestone> {
    const goal = this.goals.get(goalId)
    if (!goal) throw new Error('404:GOAL_NOT_FOUND')
    const title = input.title.trim()
    if (title.length === 0 || title.length > 200) throw new Error('422:INVALID_GOAL')
    const now = new Date().toISOString()
    const milestone: Milestone = {
      id: crypto.randomUUID(),
      goalId,
      title,
      dueDate: input.dueDate ?? null,
      completed: false,
      position: goal.milestones.length + 1,
      version: 1,
      createdAt: now,
      updatedAt: now
    }
    goal.milestones.push(milestone)
    MemoryBridge.refreshProgress(goal)
    return milestone
  }

  async goalUpdateMilestone(
    _baseUrl: string,
    goalId: string,
    milestoneId: string,
    expectedVersion: number,
    patch: MilestonePatch
  ): Promise<Milestone> {
    const goal = this.goals.get(goalId)
    if (!goal) throw new Error('404:GOAL_NOT_FOUND')
    const milestone = goal.milestones.find((candidate) => candidate.id === milestoneId)
    if (!milestone) throw new Error('404:MILESTONE_NOT_FOUND')
    if (milestone.version !== expectedVersion) throw new Error('409:VERSION_CONFLICT')
    if (patch.title !== undefined && (patch.title.trim().length === 0 || patch.title.length > 200)) {
      throw new Error('422:INVALID_GOAL')
    }
    milestone.title = patch.title?.trim() ?? milestone.title
    milestone.dueDate = patch.dueDate === undefined ? milestone.dueDate : patch.dueDate
    milestone.completed = patch.completed ?? milestone.completed
    milestone.position = patch.position ?? milestone.position
    milestone.version += 1
    milestone.updatedAt = new Date().toISOString()
    MemoryBridge.refreshProgress(goal)
    return milestone
  }

  async focusStats(
    _baseUrl: string,
    from: string,
    to: string,
    timeZone: string
  ): Promise<FocusStats> {
    const days = new Map<string, FocusDayStat>()
    let totalSessions = 0
    let completedSessions = 0
    let abandonedSessions = 0
    let actualSeconds = 0
    for (const session of this.focusSessions.values()) {
      const date = session.startedAt.slice(0, 10)
      if (date < from || date > to) continue
      totalSessions += 1
      const day = days.get(date) ?? { date, completedSessions: 0, actualSeconds: 0 }
      if (session.state === 'completed') {
        completedSessions += 1
        day.completedSessions += 1
        day.actualSeconds += session.actualSeconds
        actualSeconds += session.actualSeconds
      } else if (session.state === 'abandoned') {
        abandonedSessions += 1
        day.actualSeconds += session.actualSeconds
        actualSeconds += session.actualSeconds
      }
      days.set(date, day)
    }
    return {
      from,
      to,
      timeZone,
      totalSessions,
      completedSessions,
      abandonedSessions,
      actualSeconds,
      days: [...days.values()].sort((left, right) => left.date.localeCompare(right.date))
    }
  }

  private readonly notes = new Map<string, Note>()
  private readonly trashedNotes = new Map<string, Note>()
  private readonly noteFolders = new Map<string, NoteFolder>()

  async noteList(
    _baseUrl: string,
    input: { query?: string; taskId?: string | null; limit?: number } = {}
  ): Promise<Note[]> {
    const query = (input.query ?? '').trim().toLowerCase()
    return [...this.notes.values()]
      .filter((note) => {
        if (input.taskId && note.taskId !== input.taskId) return false
        if (query.length === 0) return true
        return (
          note.title.toLowerCase().includes(query) || note.content.toLowerCase().includes(query)
        )
      })
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || left.id.localeCompare(right.id))
      .slice(0, input.limit ?? 50)
  }

  async noteCreate(
    _baseUrl: string,
    input: { title?: string; content: string; taskId?: string | null; folderId?: string | null }
  ): Promise<Note> {
    const title = (input.title ?? '').trim()
    const content = input.content ?? ''
    if (title.length > 200 || content.length > 20000 || (title.length === 0 && content.trim().length === 0)) {
      throw new Error('422:INVALID_NOTE')
    }
    const folderId = input.folderId ?? null
    if (folderId !== null && !this.noteFolders.has(folderId)) {
      throw new Error('422:INVALID_NOTE_FOLDER')
    }
    const now = new Date().toISOString()
    const note: Note = {
      id: crypto.randomUUID(),
      title,
      content,
      taskId: input.taskId ?? null,
      version: 1,
      createdAt: now,
      updatedAt: now,
      folderId
    }
    this.notes.set(note.id, note)
    return note
  }

  async noteUpdate(
    _baseUrl: string,
    noteId: string,
    expectedVersion: number,
    patch: { title?: string; content?: string }
  ): Promise<Note> {
    const note = this.notes.get(noteId)
    if (!note) throw new Error('404:NOTE_NOT_FOUND')
    if (note.version !== expectedVersion) throw new Error('409:VERSION_CONFLICT')
    const title = patch.title === undefined ? note.title : patch.title.trim()
    const content = patch.content === undefined ? note.content : patch.content
    if (title.length > 200 || content.length > 20000 || (title.length === 0 && content.trim().length === 0)) {
      throw new Error('422:INVALID_NOTE')
    }
    const updated: Note = {
      ...note,
      title,
      content,
      version: note.version + 1,
      updatedAt: new Date().toISOString()
    }
    this.notes.set(noteId, updated)
    return updated
  }

  async noteDelete(
    _baseUrl: string,
    noteId: string,
    expectedVersion: number
  ): Promise<void> {
    const note = this.notes.get(noteId)
    if (!note) throw new Error('404:NOTE_NOT_FOUND')
    if (note.version !== expectedVersion) throw new Error('409:VERSION_CONFLICT')
    const deletedAt = new Date().toISOString()
    this.trashedNotes.set(noteId, {
      ...note,
      version: note.version + 1,
      updatedAt: deletedAt,
      deletedAt
    })
    this.notes.delete(noteId)
  }

  async noteTrash(): Promise<Note[]> {
    return [...this.trashedNotes.values()].sort(
      (left, right) =>
        (right.deletedAt ?? '').localeCompare(left.deletedAt ?? '') ||
        left.id.localeCompare(right.id)
    )
  }

  async noteRestore(noteId: string): Promise<Note> {
    const note = this.trashedNotes.get(noteId)
    if (!note) throw new Error('404:NOTE_NOT_FOUND')
    const folderId =
      note.folderId !== null && this.noteFolders.has(note.folderId) ? note.folderId : null
    const restored: Note = {
      ...note,
      folderId,
      version: note.version + 1,
      updatedAt: new Date().toISOString(),
      deletedAt: null
    }
    this.trashedNotes.delete(noteId)
    this.notes.set(noteId, restored)
    return restored
  }

  async notePurge(noteId: string, expectedVersion: number): Promise<void> {
    const note = this.trashedNotes.get(noteId)
    if (!note) throw new Error('404:NOTE_NOT_FOUND')
    if (note.version !== expectedVersion) throw new Error('409:VERSION_CONFLICT')
    this.trashedNotes.delete(noteId)
  }

  async noteEmptyTrash(): Promise<void> {
    this.trashedNotes.clear()
  }

  async listNoteFolders(): Promise<NoteFolder[]> {
    return [...this.noteFolders.values()].sort(
      (left, right) =>
        left.sortOrder - right.sortOrder ||
        left.name.localeCompare(right.name, 'zh') ||
        left.id.localeCompare(right.id)
    )
  }

  async createNoteFolder(input: {
    id: string
    name: string
    parentId: string | null
  }): Promise<NoteFolder> {
    const name = input.name.trim()
    if (input.id === '' || name.length === 0 || name.length > 60) {
      throw new Error('422:INVALID_NOTE_FOLDER')
    }
    if (this.noteFolders.has(input.id)) throw new Error('422:NOTE_FOLDER_EXISTS')
    if (input.parentId !== null && !this.noteFolders.has(input.parentId)) {
      throw new Error('422:INVALID_NOTE_FOLDER')
    }
    const siblings = [...this.noteFolders.values()].filter(
      (folder) => folder.parentId === input.parentId
    )
    const sortOrder = Math.max(0, ...siblings.map((folder) => folder.sortOrder)) + 1
    const now = new Date().toISOString()
    const folder: NoteFolder = {
      id: input.id,
      name,
      parentId: input.parentId,
      sortOrder,
      createdAt: now,
      updatedAt: now
    }
    this.noteFolders.set(folder.id, folder)
    return folder
  }

  async renameNoteFolder(id: string, name: string): Promise<NoteFolder> {
    const folder = this.noteFolders.get(id)
    if (!folder) throw new Error('422:NOTE_FOLDER_NOT_FOUND')
    const trimmed = name.trim()
    if (trimmed.length === 0 || trimmed.length > 60) {
      throw new Error('422:INVALID_NOTE_FOLDER')
    }
    const updated: NoteFolder = {
      ...folder,
      name: trimmed,
      updatedAt: new Date().toISOString()
    }
    this.noteFolders.set(id, updated)
    return updated
  }

  async deleteNoteFolder(id: string): Promise<void> {
    const folder = this.noteFolders.get(id)
    if (!folder) throw new Error('422:NOTE_FOLDER_NOT_FOUND')
    for (const candidate of this.noteFolders.values()) {
      if (candidate.parentId === id) this.noteFolders.set(candidate.id, { ...candidate, parentId: folder.parentId })
    }
    for (const note of this.notes.values()) {
      if (note.folderId === id) this.notes.set(note.id, { ...note, folderId: folder.parentId })
    }
    for (const note of this.trashedNotes.values()) {
      if (note.folderId === id) {
        this.trashedNotes.set(note.id, { ...note, folderId: folder.parentId })
      }
    }
    this.noteFolders.delete(id)
  }

  async moveNoteToFolder(noteId: string, folderId: string | null): Promise<void> {
    const note = this.notes.get(noteId)
    if (!note) throw new Error('404:NOTE_NOT_FOUND')
    if (folderId !== null && !this.noteFolders.has(folderId)) {
      throw new Error('422:NOTE_FOLDER_NOT_FOUND')
    }
    this.notes.set(noteId, { ...note, folderId })
  }

  async goalBreakdownPreview(
    _baseUrl: string,
    goalId: string,
    guidance?: string
  ): Promise<GoalBreakdownSuggestion[]> {
    const goal = this.goals.get(goalId)
    if (!goal) throw new Error('404:GOAL_NOT_FOUND')
    const source = guidance?.trim() || goal.title
    return source
      .split(/[,，、；;。]/)
      .map((part) => part.trim())
      .filter((part) => part.length > 0)
      .slice(0, 5)
      .map((title, index) => ({ title, estimateMinutes: null, position: index + 1 }))
  }

  async goalDeleteMilestone(
    _baseUrl: string,
    goalId: string,
    milestoneId: string,
    expectedVersion: number
  ): Promise<void> {
    const goal = this.goals.get(goalId)
    if (!goal) throw new Error('404:GOAL_NOT_FOUND')
    const milestone = goal.milestones.find((candidate) => candidate.id === milestoneId)
    if (!milestone) throw new Error('404:MILESTONE_NOT_FOUND')
    if (milestone.version !== expectedVersion) throw new Error('409:VERSION_CONFLICT')
    goal.milestones = goal.milestones.filter((candidate) => candidate.id !== milestoneId)
    MemoryBridge.refreshProgress(goal)
  }

  async focusPage(
    _baseUrl: string,
    input: { limit?: number; taskId?: string | null; cursor?: string | null } = {}
  ): Promise<FocusPage> {
    const limit = input.limit ?? 20
    const offset = input.cursor ? Number.parseInt(input.cursor, 10) : 0
    if (!Number.isFinite(offset) || offset < 0) throw new Error('400:INVALID_CURSOR')
    const filtered = [...this.focusSessions.values()]
      .filter((session) => !input.taskId || session.taskId === input.taskId)
      .sort((left, right) => right.startedAt.localeCompare(left.startedAt))
    const items = filtered.slice(offset, offset + limit)
    const nextCursor = offset + limit < filtered.length ? String(offset + limit) : null
    return { items, nextCursor }
  }

  async goalDelete(
    _baseUrl: string,
    goalId: string,
    expectedVersion: number
  ): Promise<void> {
    const goal = this.goals.get(goalId)
    if (!goal) throw new Error('404:GOAL_NOT_FOUND')
    if (goal.version !== expectedVersion) throw new Error('409:VERSION_CONFLICT')
    this.goals.delete(goalId)
  }

  async goalReorderMilestones(
    _baseUrl: string,
    goalId: string,
    expectedVersion: number,
    milestoneIds: string[]
  ): Promise<Goal> {
    const goal = this.goals.get(goalId)
    if (!goal) throw new Error('404:GOAL_NOT_FOUND')
    if (goal.version !== expectedVersion) throw new Error('409:VERSION_CONFLICT')
    const current = goal.milestones
    if (current.length !== milestoneIds.length ||
        new Set(milestoneIds).size !== milestoneIds.length ||
        current.some((milestone) => !milestoneIds.includes(milestone.id))) {
      throw new Error('422:INVALID_MILESTONE_ORDER')
    }
    goal.milestones = milestoneIds.map((id, index) => {
      const milestone = current.find((candidate) => candidate.id === id)!
      return { ...milestone, position: index + 1, version: milestone.version + 1 }
    })
    goal.version += 1
    goal.updatedAt = new Date().toISOString()
    return { ...goal, milestones: [...goal.milestones] }
  }

  async saveFocusReport(filename: string, content: string): Promise<string> {
    if (content.length === 0) throw new Error('400:EMPTY_REPORT')
    return 'downloads/' + filename
  }

  async saveFocusReportAs(filename: string, content: string): Promise<string | null> {
    if (content.length === 0) throw new Error('400:EMPTY_REPORT')
    return 'chosen/' + filename
  }

  private readonly noteAttachments = new Map<string, NoteAttachment[]>()

  async noteAttachmentList(
    _baseUrl: string,
    noteId: string
  ): Promise<NoteAttachment[]> {
    return [...(this.noteAttachments.get(noteId) ?? [])]
  }

  async noteAttachmentBytes(): Promise<number[]> {
    return [137, 80, 78, 71, 13, 10, 26, 10]
  }

  async noteAttachmentOpen(): Promise<string> {
    return 'memory-preview.tmp'
  }

  async noteAttachmentUpload(
    _baseUrl: string,
    noteId: string,
    path: string
  ): Promise<NoteAttachment> {
    const filename = path.split(/[\\/]/).pop() ?? 'attachment'
    const extension = filename.toLowerCase().split('.').pop() ?? ''
    const type =
      extension === 'txt'
        ? 'text/plain'
        : extension === 'md'
          ? 'text/markdown'
          : extension === 'png'
            ? 'image/png'
            : extension === 'jpg' || extension === 'jpeg'
              ? 'image/jpeg'
              : extension === 'pdf'
                ? 'application/pdf'
                : ''
    if (!type) throw new Error('415:UNSUPPORTED_ATTACHMENT_TYPE')
    const attachment: NoteAttachment = {
      id: crypto.randomUUID(),
      noteId,
      filename,
      contentType: type,
      sizeBytes: 1024,
      createdAt: new Date().toISOString()
    }
    this.noteAttachments.set(noteId, [...(this.noteAttachments.get(noteId) ?? []), attachment])
    return attachment
  }

  async noteAttachmentDownload(
    _baseUrl: string,
    _noteId: string,
    attachmentId: string
  ): Promise<string | null> {
    return 'downloads/' + attachmentId
  }

  async noteAttachmentDelete(
    _baseUrl: string,
    noteId: string,
    attachmentId: string
  ): Promise<void> {
    this.noteAttachments.set(
      noteId,
      (this.noteAttachments.get(noteId) ?? []).filter((item) => item.id !== attachmentId)
    )
  }

  async pickNoteAttachment(): Promise<string | null> {
    return '/tmp/note.txt'
  }

  private readonly workdayOverrides = new Map<string, 'holiday' | 'workday'>()

  async workdayDays(
    _baseUrl: string,
    from: string,
    to: string
  ): Promise<WorkdayDay[]> {
    const days: WorkdayDay[] = []
    const last = new Date(to + 'T00:00:00Z')
    for (let cursor = new Date(from + 'T00:00:00Z'); cursor <= last; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
      const date = cursor.toISOString().slice(0, 10)
      const override = this.workdayOverrides.get(date)
      const weekend = cursor.getUTCDay() === 0 || cursor.getUTCDay() === 6
      days.push({ date, kind: override ?? (weekend ? 'holiday' : 'workday') })
    }
    return days
  }

  async workdayOverrideSet(
    _baseUrl: string,
    date: string,
    kind: 'holiday' | 'workday'
  ): Promise<void> {
    this.workdayOverrides.set(date, kind)
  }

  async workdayOverrideClear(
    _baseUrl: string,
    date: string
  ): Promise<void> {
    this.workdayOverrides.delete(date)
  }

  async workdayImport(
    _baseUrl: string,
    items: WorkdayImportItem[]
  ): Promise<void> {
    for (const item of items) this.workdayOverrides.set(item.date, item.kind)
  }

  async exportConflicts(): Promise<string> {
    return JSON.stringify({
      schema_version: 'conflict-ledger-v1',
      exported_at: new Date().toISOString(),
      conflicts: []
    })
  }

  async listConflicts(): Promise<ConflictIssue[]> {
    return []
  }

  async resolveConflict(_mutationId: string, _strategy: ConflictStrategy): Promise<boolean> {
    return false
  }

  async outboxIssues(): Promise<OutboxIssue[]> {
    return []
  }

  async discardMutation(_mutationId: string): Promise<boolean> {
    return false
  }

  async outboxStatus(): Promise<{ pending: number; failed: number }> {
    return { pending: 0, failed: 0 }
  }

  async listHabitLogs(habitId: string, from: string, to: string): Promise<HabitLog[]> {
    return [...this.habitLogs.values()]
      .filter((log) => log.habitId === habitId && log.logDate >= from && log.logDate <= to)
      .sort((left, right) => left.logDate.localeCompare(right.logDate))
  }

  async upsertHabitLog(input: {
    habitId: string
    logDate: string
    quantity: number
    status: 'done' | 'skipped'
  }): Promise<HabitLog> {
    if (!this.habits.has(input.habitId)) throw new Error('HABIT_NOT_FOUND')
    const key = `${input.habitId}:${input.logDate}`
    const existing = this.habitLogs.get(key)
    const log: HabitLog = {
      id: existing?.id ?? crypto.randomUUID(),
      habitId: input.habitId,
      logDate: input.logDate,
      quantity: Math.max(0, input.quantity),
      status: input.status,
      version: (existing?.version ?? 0) + 1,
      updatedAt: new Date().toISOString(),
      note: existing?.note ?? '',
      mood: existing?.mood ?? null
    }
    this.habitLogs.set(key, log)
    return log
  }

  async updateHabitLogJournal(input: HabitLogJournalInput): Promise<HabitLog> {
    const key = input.habitId + ':' + input.logDate
    const existing = this.habitLogs.get(key)
    if (!existing) throw new Error('HABIT_LOG_NOT_FOUND')
    if (input.note.length > 2000) throw new Error('INVALID_HABIT_LOG')
    if (input.mood !== null && (!Number.isInteger(input.mood) || input.mood < 1 || input.mood > 5)) {
      throw new Error('INVALID_HABIT_LOG')
    }
    const log: HabitLog = { ...existing, note: input.note.trim(), mood: input.mood }
    this.habitLogs.set(key, log)
    return log
  }
}

type Invoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>

interface RawTaskList {
  id: string
  name: string
  kind: string
  version: number
  description?: string | null
  color?: string | null
  icon?: string | null
  parent_id?: string | null
  layout?: string | null
  sort_order?: number | null
}

function normalizeListLayout(value: string | null | undefined): ProjectListLayout {
  return value === 'table' || value === 'card' || value === 'calendar' ? value : 'list'
}

function toTaskList(row: RawTaskList): TaskList {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    version: row.version,
    description: row.description ?? '',
    color: row.color ?? null,
    icon: row.icon ?? null,
    parentId: row.parent_id ?? null,
    layout: normalizeListLayout(row.layout),
    sortOrder: row.sort_order ?? 0
  }
}

interface RawTask {
  id: string
  list_id: string
  title: string
  description?: string
  status: Task['status']
  version: number
  priority?: number
  all_day?: boolean
  time_zone?: string
  start_at?: string | null
  due_at?: string | null
  due_local_date?: string | null
  reminder_at?: string | null
}

function toTask(row: RawTask): Task {
  return {
    id: row.id,
    listId: row.list_id,
    title: row.title,
    description: row.description ?? '',
    status: row.status,
    version: row.version,
    priority: row.priority ?? 0,
    allDay: row.all_day ?? false,
    timeZone: row.time_zone && row.time_zone !== '' ? row.time_zone : 'Asia/Shanghai',
    startAt: row.start_at ?? null,
    dueAt: row.due_at ?? null,
    dueLocalDate: row.due_local_date ?? null,
    reminderAt: row.reminder_at ?? null
  }
}

interface RawStep {
  id: string
  task_id: string
  title: string
  is_done: boolean
  position: number
  estimate_minutes?: number | null
  reminder_at?: string | null
  version: number
}

function toStep(row: RawStep): Step {
  return {
    id: row.id,
    taskId: row.task_id,
    title: row.title,
    isDone: row.is_done,
    position: row.position,
    estimateMinutes: row.estimate_minutes ?? null,
    reminderAt: row.reminder_at ?? null,
    version: row.version
  }
}

interface RawTag {
  id: string
  name: string
  description?: string | null
  color: string
  version: number
}

function toTag(row: RawTag): Tag {
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? '',
    color: row.color,
    version: row.version
  }
}

interface RawTaskTag {
  task_id: string
  tag_id: string
}

interface RawSyncSummary {
  pushed: number
  duplicates: number
  conflicts: string[]
  rejected: number
  pulled: number
  skipped_stale: number
  cursor: string | null
}

interface RawHabit {
  id: string
  title: string
  schedule_type: 'daily' | 'weekly' | 'weekdays'
  weekdays: number[] | null
  target_quantity: number
  unit: string
  time_zone: string
  paused_at: string | null
  version: number
  updated_at: string
  icon?: string | null
  goal_type?: HabitGoalType | null
  start_date?: string | null
  duration_days?: number | null
  reminder_time?: string | null
  auto_log?: boolean | null
}

interface RawHabitLog {
  id: string
  habit_id: string
  log_date: string
  quantity: number
  status: 'done' | 'skipped'
  version: number
  updated_at: string
  note?: string | null
  mood?: number | null
}

function toHabit(row: RawHabit): Habit {
  return {
    id: row.id,
    title: row.title,
    scheduleType: row.schedule_type,
    weekdays: row.weekdays,
    targetQuantity: row.target_quantity,
    unit: row.unit,
    timeZone: row.time_zone,
    pausedAt: row.paused_at,
    version: row.version,
    updatedAt: row.updated_at,
    icon: row.icon || '😊',
    goalType: row.goal_type === 'quantity' ? 'quantity' : 'once',
    startDate: row.start_date ?? '',
    durationDays: row.duration_days ?? null,
    reminderTime: row.reminder_time ?? null,
    autoLog: row.auto_log ?? true
  }
}

function toHabitLog(row: RawHabitLog): HabitLog {
  return {
    id: row.id,
    habitId: row.habit_id,
    logDate: row.log_date,
    quantity: row.quantity,
    status: row.status,
    version: row.version,
    updatedAt: row.updated_at,
    note: row.note ?? '',
    mood: row.mood ?? null
  }
}

interface RawNote {
  id: string
  title: string
  content: string
  task_id: string | null
  version: number
  created_at: string
  updated_at: string
  folder_id?: string | null
  deleted_at?: string | null
}

function toNote(row: RawNote): Note {
  return {
    id: row.id,
    title: row.title,
    content: row.content,
    taskId: row.task_id,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    folderId: row.folder_id ?? null,
    deletedAt: row.deleted_at ?? null
  }
}

interface RawNoteFolder {
  id: string
  name: string
  parent_id: string | null
  sort_order: number
  created_at: string
  updated_at: string
}

function toNoteFolder(row: RawNoteFolder): NoteFolder {
  return {
    id: row.id,
    name: row.name,
    parentId: row.parent_id,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

interface RawMilestone {
  id: string
  goal_id: string
  title: string
  due_date: string | null
  completed: boolean
  position: number
  version: number
  created_at: string
  updated_at: string
}

interface RawGoal {
  id: string
  title: string
  description: string
  target_date: string | null
  status: GoalState
  version: number
  created_at: string
  updated_at: string
  progress: { completed_milestones: number; total_milestones: number; percent: number }
  milestones: RawMilestone[]
}

function toMilestone(row: RawMilestone): Milestone {
  return {
    id: row.id,
    goalId: row.goal_id,
    title: row.title,
    dueDate: row.due_date,
    completed: row.completed,
    position: row.position,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

function toGoal(row: RawGoal): Goal {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    targetDate: row.target_date,
    status: row.status,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    progress: {
      completedMilestones: row.progress.completed_milestones,
      totalMilestones: row.progress.total_milestones,
      percent: row.progress.percent
    },
    milestones: row.milestones.map(toMilestone)
  }
}

interface RawFocusSession {
  id: string
  task_id: string | null
  started_at: string
  ended_at: string | null
  planned_seconds: number
  actual_seconds: number
  break_seconds: number
  state: FocusState
  version: number
  created_at: string
  updated_at: string
}

function toFocusSession(row: RawFocusSession): FocusSession {
  return {
    id: row.id,
    taskId: row.task_id,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    plannedSeconds: row.planned_seconds,
    actualSeconds: row.actual_seconds,
    breakSeconds: row.break_seconds,
    state: row.state,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

/** The Tauri shell exposes the same operations as commands backed by the Rust core. */
export class TauriBridge implements DesktopBridge {
  constructor(private readonly invoke: Invoke) {}

  async listTasks(listId: string): Promise<Task[]> {
    const rows = await this.invoke<RawTask[]>('list_tasks', { listId })
    return rows.map(toTask)
  }

  async listAllTasks(): Promise<Task[]> {
    const rows = await this.invoke<RawTask[]>('list_all_tasks')
    return rows.map(toTask)
  }

  async listTaskLists(): Promise<TaskList[]> {
    const rows = await this.invoke<RawTaskList[]>('list_task_lists')
    return rows.map(toTaskList)
  }

  async createProjectList(input: CreateProjectListInput): Promise<TaskList> {
    const row = await this.invoke<RawTaskList>('create_project_list', {
      id: input.id,
      name: input.name,
      description: input.description ?? null,
      color: input.color ?? null,
      icon: input.icon ?? null,
      parentId: input.parentId ?? null,
      layout: input.layout ?? 'list',
      sortOrder: input.sortOrder ?? 0
    })
    return toTaskList(row)
  }

  async updateProjectList(input: UpdateProjectListInput): Promise<TaskList> {
    const row = await this.invoke<RawTaskList>('update_project_list', {
      id: input.id,
      name: input.name,
      description: input.description ?? null,
      color: input.color ?? null,
      icon: input.icon ?? null,
      parentId: input.parentId ?? null,
      layout: input.layout ?? 'list',
      sortOrder: input.sortOrder ?? 0,
      expectedVersion: input.expectedVersion
    })
    return toTaskList(row)
  }

  async deleteProjectList(id: string, expectedVersion: number): Promise<void> {
    await this.invoke<void>('delete_project_list', { id, expectedVersion })
  }

  async updateTaskStatus(id: string, expectedVersion: number, status: Task['status']): Promise<Task> {
    const row = await this.invoke<RawTask>('update_task_status', { id, expectedVersion, status })
    return toTask(row)
  }

  async updateTask(id: string, expectedVersion: number, patch: TaskUpdate): Promise<Task> {
    const row = await this.invoke<RawTask>('update_task', {
      id,
      expectedVersion,
      title: patch.title ?? null,
      description: patch.description ?? null,
      status: patch.status ?? null,
      priority: patch.priority ?? null,
      listId: patch.listId ?? null,
      allDay: patch.allDay ?? null,
      dueLocalDate: patch.dueLocalDate === undefined ? null : patch.dueLocalDate,
      clearDueDate: patch.dueLocalDate === null,
      startAt: patch.startAt ?? null,
      dueAt: patch.dueAt ?? null,
      clearTimes:
        patch.startAt === null &&
        patch.dueAt === null &&
        (patch.dueLocalDate ?? null) === null,
      reminderAt: patch.reminderAt === undefined ? null : patch.reminderAt,
      clearReminder: patch.reminderAt === null
    })
    return toTask(row)
  }

  async deleteTask(id: string, expectedVersion: number): Promise<void> {
    await this.invoke<void>('delete_task', { id, expectedVersion })
  }

  async createTask(input: CreateTaskInput): Promise<Task> {
    const row = await this.invoke<RawTask>('create_task', {
      id: input.id,
      listId: input.listId,
      title: input.title,
      priority: input.priority ?? 0,
      allDay: input.allDay ?? (input.dueAt == null && (input.dueLocalDate ?? null) !== null),
      startAt: input.startAt ?? null,
      dueAt: input.dueAt ?? null,
      dueLocalDate: input.dueLocalDate ?? null,
      reminderAt: input.reminderAt ?? null
    })
    return toTask(row)
  }

  async listSteps(taskId: string): Promise<Step[]> {
    const rows = await this.invoke<RawStep[]>('list_steps', { taskId })
    return rows.map(toStep)
  }

  async createStep(input: NewStepInput): Promise<Step> {
    const row = await this.invoke<RawStep>('create_step', {
      id: input.id,
      taskId: input.taskId,
      title: input.title,
      position: input.position ?? 0,
      estimateMinutes: input.estimateMinutes ?? null,
      reminderAt: input.reminderAt ?? null
    })
    return toStep(row)
  }

  async updateStep(id: string, expectedVersion: number, patch: StepUpdate): Promise<Step> {
    const row = await this.invoke<RawStep>('update_step', {
      id,
      expectedVersion,
      title: patch.title ?? null,
      isDone: patch.isDone ?? null,
      position: patch.position ?? null,
      estimateMinutes: patch.estimateMinutes === undefined ? null : patch.estimateMinutes,
      clearEstimate: patch.estimateMinutes === null,
      reminderAt: patch.reminderAt === undefined ? null : patch.reminderAt,
      clearReminder: patch.reminderAt === null
    })
    return toStep(row)
  }

  async deleteStep(id: string, expectedVersion: number): Promise<void> {
    await this.invoke<void>('delete_step', { id, expectedVersion })
  }

  async listTags(): Promise<Tag[]> {
    const rows = await this.invoke<RawTag[]>('list_tags')
    return rows.map(toTag)
  }

  async createTag(input: NewTagInput): Promise<Tag> {
    const row = await this.invoke<RawTag>('create_tag', {
      id: input.id,
      name: input.name,
      description: input.description,
      color: input.color
    })
    return toTag(row)
  }

  async listTaskTags(): Promise<TaskTagSet[]> {
    const rows = await this.invoke<RawTaskTag[]>('list_task_tags')
    const byTask = new Map<string, string[]>()
    for (const row of rows) {
      const values = byTask.get(row.task_id) ?? []
      values.push(row.tag_id)
      byTask.set(row.task_id, values)
    }
    return [...byTask.entries()].map(([taskId, tagIds]) => ({ taskId, tagIds }))
  }

  async setTaskTags(taskId: string, tagIds: string[]): Promise<void> {
    await this.invoke<void>('set_task_tags', { taskId, tagIds })
  }

  async requestRegisterCode(baseUrl: string, email: string, deviceId: string): Promise<string> {
    return this.invoke<string>('request_register_code', { baseUrl, email, deviceId })
  }

  async registerAccount(
    baseUrl: string,
    nickname: string,
    email: string,
    password: string,
    code: string,
    deviceId: string
  ): Promise<AuthUser> {
    return this.invoke<AuthUser>('register_account', {
      baseUrl,
      nickname,
      email,
      password,
      code,
      deviceId
    })
  }

  async requestPasswordResetCode(
    baseUrl: string,
    email: string,
    deviceId: string
  ): Promise<string> {
    return this.invoke<string>('request_password_reset_code', { baseUrl, email, deviceId })
  }

  async resetPassword(
    baseUrl: string,
    email: string,
    password: string,
    code: string,
    deviceId: string
  ): Promise<AuthUser> {
    return this.invoke<AuthUser>('reset_password', {
      baseUrl,
      email,
      password,
      code,
      deviceId
    })
  }

  async changePassword(
    baseUrl: string,
    currentPassword: string,
    newPassword: string,
    deviceId: string
  ): Promise<AuthUser> {
    return this.invoke<AuthUser>('change_password', {
      baseUrl,
      currentPassword,
      newPassword,
      deviceId
    })
  }

  async requestEmailChangeCode(
    baseUrl: string,
    newEmail: string,
    currentPassword: string,
    deviceId: string
  ): Promise<string> {
    return this.invoke<string>('request_email_change_code', {
      baseUrl,
      newEmail,
      currentPassword,
      deviceId
    })
  }

  async changeEmail(
    baseUrl: string,
    newEmail: string,
    currentPassword: string,
    code: string,
    deviceId: string
  ): Promise<AuthUser> {
    return this.invoke<AuthUser>('change_email', {
      baseUrl,
      newEmail,
      currentPassword,
      code,
      deviceId
    })
  }

  async requestLoginCode(baseUrl: string, email: string, deviceId: string): Promise<string> {
    return this.invoke<string>('request_login_code', { baseUrl, email, deviceId })
  }

  async loginWithPassword(
    baseUrl: string,
    email: string,
    password: string,
    deviceName: string,
    deviceId: string
  ): Promise<SessionSnapshot> {
    return this.invoke<SessionSnapshot>('login_with_password', {
      baseUrl,
      email,
      password,
      deviceName,
      deviceId
    })
  }

  async loginWithCode(
    baseUrl: string,
    email: string,
    code: string,
    deviceName: string,
    deviceId: string
  ): Promise<SessionSnapshot> {
    return this.invoke<SessionSnapshot>('login_with_code', {
      baseUrl,
      email,
      code,
      deviceName,
      deviceId
    })
  }

  async restoreSession(baseUrl: string): Promise<SessionSnapshot> {
    return this.invoke<SessionSnapshot>('restore_session', { baseUrl })
  }

  async sessionSnapshot(): Promise<SessionSnapshot> {
    return this.invoke<SessionSnapshot>('session_snapshot')
  }

  async accountProfile(): Promise<AuthUser | null> {
    return this.invoke<AuthUser | null>('account_binding')
  }

  async listDevices(baseUrl: string): Promise<DeviceSession[]> {
    const rows = await this.invoke<
      Array<{
        id: string
        device_name: string
        platform: string
        version: number
        created_at: string
        is_current: boolean
      }>
    >('list_devices', { baseUrl })
    return rows.map((row) => ({
      id: row.id,
      deviceName: row.device_name,
      platform: row.platform,
      version: row.version,
      createdAt: row.created_at,
      isCurrent: row.is_current
    }))
  }

  async revokeDevice(
    baseUrl: string,
    deviceId: string,
    expectedVersion: number
  ): Promise<void> {
    await this.invoke<void>('revoke_device', { baseUrl, deviceId, expectedVersion })
  }

  async signOut(baseUrl: string, online: boolean): Promise<void> {
    if (online) {
      await this.invoke<void>('sign_out_server', { baseUrl })
    } else {
      await this.invoke<void>('sign_out_local')
    }
  }

  async runSync(input: SyncInput): Promise<SyncSummary> {
    const result = await this.invoke<RawSyncSummary>('run_sync', {
      baseUrl: input.baseUrl,
      deviceId: input.deviceId
    })
    return {
      pushed: result.pushed,
      duplicates: result.duplicates,
      conflicts: result.conflicts,
      rejected: result.rejected,
      pulled: result.pulled,
      skippedStale: result.skipped_stale,
      cursor: result.cursor
    }
  }

  async listHabits(): Promise<Habit[]> {
    const rows = await this.invoke<RawHabit[]>('list_habits')
    return rows.map(toHabit)
  }

  async createHabit(input: CreateHabitInput): Promise<Habit> {
    const row = await this.invoke<RawHabit>('create_habit', {
      id: input.id,
      title: input.title,
      scheduleType: input.scheduleType,
      weekdays: input.weekdays ?? null,
      targetQuantity: input.targetQuantity,
      unit: input.unit,
      timeZone: input.timeZone,
      icon: input.icon ?? null,
      goalType: input.goalType ?? null,
      startDate: input.startDate ?? null,
      durationDays: input.durationDays ?? null,
      reminderTime: input.reminderTime ?? null,
      autoLog: input.autoLog ?? null
    })
    return toHabit(row)
  }

  async updateHabit(habitId: string, patch: HabitPatch): Promise<Habit> {
    const row = await this.invoke<RawHabit>('update_habit', {
      habitId,
      title: patch.title ?? null,
      scheduleType: patch.scheduleType ?? null,
      weekdays: patch.weekdays ?? null,
      targetQuantity: patch.targetQuantity ?? null,
      unit: patch.unit ?? null,
      paused: patch.paused ?? null,
      icon: patch.icon ?? null,
      goalType: patch.goalType ?? null,
      startDate: patch.startDate ?? null,
      durationDays: patch.durationDays === undefined ? null : patch.durationDays,
      clearDuration: patch.durationDays === null,
      reminderTime: patch.reminderTime === undefined ? null : patch.reminderTime,
      clearReminder: patch.reminderTime === null,
      autoLog: patch.autoLog ?? null
    })
    return toHabit(row)
  }

  async deleteHabit(habitId: string, expectedVersion: number): Promise<void> {
    await this.invoke<void>('delete_habit', { habitId, expectedVersion })
  }

  async listHabitLogs(habitId: string, from: string, to: string): Promise<HabitLog[]> {
    const rows = await this.invoke<RawHabitLog[]>('list_habit_logs', { habitId, from, to })
    return rows.map(toHabitLog)
  }

  async updateHabitLogJournal(input: HabitLogJournalInput): Promise<HabitLog> {
    const row = await this.invoke<RawHabitLog>('update_habit_log_journal', {
      habitId: input.habitId,
      logDate: input.logDate,
      note: input.note,
      mood: input.mood
    })
    return toHabitLog(row)
  }

  async focusList(
    baseUrl: string,
    limit = 20,
    taskId: string | null = null
  ): Promise<FocusSession[]> {
    const rows = await this.invoke<RawFocusSession[]>('focus_list', {
      baseUrl,
      limit,
      taskId
    })
    return rows.map(toFocusSession)
  }

  async focusStart(
    baseUrl: string,
    plannedSeconds: number,
    taskId: string | null = null
  ): Promise<FocusSession> {
    const row = await this.invoke<RawFocusSession>('focus_start', {
      baseUrl,
      taskId,
      plannedSeconds
    })
    return toFocusSession(row)
  }

  async focusUpdate(
    baseUrl: string,
    sessionId: string,
    expectedVersion: number,
    update: FocusUpdate
  ): Promise<FocusSession> {
    const row = await this.invoke<RawFocusSession>('focus_update', {
      baseUrl,
      sessionId,
      expectedVersion,
      state: update.state,
      actualSeconds: update.actualSeconds,
      breakSeconds: update.breakSeconds,
      endedAt: update.endedAt ?? null
    })
    return toFocusSession(row)
  }

  async goalList(baseUrl: string): Promise<Goal[]> {
    const rows = await this.invoke<RawGoal[]>('goal_list', { baseUrl })
    return rows.map(toGoal)
  }

  async goalCreate(
    baseUrl: string,
    input: { title: string; description?: string; targetDate?: string | null }
  ): Promise<Goal> {
    const row = await this.invoke<RawGoal>('goal_create', {
      baseUrl,
      title: input.title,
      description: input.description ?? '',
      targetDate: input.targetDate ?? null
    })
    return toGoal(row)
  }

  async goalUpdate(
    baseUrl: string,
    goalId: string,
    expectedVersion: number,
    patch: GoalPatch
  ): Promise<Goal> {
    const row = await this.invoke<RawGoal>('goal_update', {
      baseUrl,
      goalId,
      expectedVersion,
      patch: {
        title: patch.title ?? null,
        description: patch.description ?? null,
        target_date: patch.targetDate ?? null,
        status: patch.status ?? null
      }
    })
    return toGoal(row)
  }

  async goalAddMilestone(
    baseUrl: string,
    goalId: string,
    input: { title: string; dueDate?: string | null }
  ): Promise<Milestone> {
    const row = await this.invoke<RawMilestone>('goal_add_milestone', {
      baseUrl,
      goalId,
      title: input.title,
      dueDate: input.dueDate ?? null
    })
    return toMilestone(row)
  }

  async goalUpdateMilestone(
    baseUrl: string,
    goalId: string,
    milestoneId: string,
    expectedVersion: number,
    patch: MilestonePatch
  ): Promise<Milestone> {
    const row = await this.invoke<RawMilestone>('goal_update_milestone', {
      baseUrl,
      goalId,
      milestoneId,
      expectedVersion,
      patch: {
        title: patch.title ?? null,
        due_date: patch.dueDate ?? null,
        completed: patch.completed ?? null,
        position: patch.position ?? null
      }
    })
    return toMilestone(row)
  }

  async focusStats(
    baseUrl: string,
    from: string,
    to: string,
    timeZone: string
  ): Promise<FocusStats> {
    const row = await this.invoke<{
      from: string
      to: string
      time_zone: string
      total_sessions: number
      completed_sessions: number
      abandoned_sessions: number
      actual_seconds: number
      days: Array<{ date: string; completed_sessions: number; actual_seconds: number }>
    }>('focus_stats', { baseUrl, from, to, timeZone })
    return {
      from: row.from,
      to: row.to,
      timeZone: row.time_zone,
      totalSessions: row.total_sessions,
      completedSessions: row.completed_sessions,
      abandonedSessions: row.abandoned_sessions,
      actualSeconds: row.actual_seconds,
      days: row.days.map((day) => ({
        date: day.date,
        completedSessions: day.completed_sessions,
        actualSeconds: day.actual_seconds
      }))
    }
  }

  async noteList(
    _baseUrl: string,
    input: { query?: string; taskId?: string | null; limit?: number } = {}
  ): Promise<Note[]> {
    const limit = input.limit ?? 50
    const rows = await this.invoke<RawNote[]>('notes_local', {
      query: input.query ?? null,
      taskId: input.taskId ?? null
    })
    return rows.map(toNote).slice(0, limit)
  }

  async noteCreate(
    _baseUrl: string,
    input: { title?: string; content: string; taskId?: string | null; folderId?: string | null }
  ): Promise<Note> {
    const row = await this.invoke<RawNote>('note_local_create', {
      title: input.title ?? '',
      content: input.content,
      taskId: input.taskId ?? null,
      folderId: input.folderId ?? null
    })
    return toNote(row)
  }

  async noteUpdate(
    _baseUrl: string,
    noteId: string,
    expectedVersion: number,
    patch: { title?: string; content?: string }
  ): Promise<Note> {
    const row = await this.invoke<RawNote>('note_local_update', {
      noteId,
      expectedVersion,
      title: patch.title ?? null,
      content: patch.content ?? null
    })
    return toNote(row)
  }

  async noteDelete(
    _baseUrl: string,
    noteId: string,
    expectedVersion: number
  ): Promise<void> {
    await this.invoke<void>('note_local_delete', { noteId, expectedVersion })
  }

  async noteTrash(): Promise<Note[]> {
    const rows = await this.invoke<RawNote[]>('notes_trash')
    return rows.map(toNote)
  }

  async noteRestore(noteId: string): Promise<Note> {
    const row = await this.invoke<RawNote>('note_local_restore', { noteId })
    return toNote(row)
  }

  async notePurge(noteId: string, expectedVersion: number): Promise<void> {
    await this.invoke<void>('note_local_purge', { noteId, expectedVersion })
  }

  async noteEmptyTrash(): Promise<void> {
    await this.invoke<void>('notes_trash_empty')
  }

  async listNoteFolders(): Promise<NoteFolder[]> {
    const rows = await this.invoke<RawNoteFolder[]>('list_note_folders')
    return rows.map(toNoteFolder)
  }

  async createNoteFolder(input: {
    id: string
    name: string
    parentId: string | null
  }): Promise<NoteFolder> {
    const row = await this.invoke<RawNoteFolder>('create_note_folder', {
      id: input.id,
      name: input.name,
      parentId: input.parentId
    })
    return toNoteFolder(row)
  }

  async renameNoteFolder(id: string, name: string): Promise<NoteFolder> {
    const row = await this.invoke<RawNoteFolder>('rename_note_folder', { id, name })
    return toNoteFolder(row)
  }

  async deleteNoteFolder(id: string): Promise<void> {
    await this.invoke<void>('delete_note_folder', { id })
  }

  async moveNoteToFolder(noteId: string, folderId: string | null): Promise<void> {
    await this.invoke<void>('move_note_to_folder', { noteId, folderId })
  }

  async noteAttachmentList(
    baseUrl: string,
    noteId: string
  ): Promise<NoteAttachment[]> {
    const rows = await this.invoke<Array<{
      id: string
      note_id: string
      filename: string
      content_type: string
      size_bytes: number
      created_at: string
    }>>('note_attachment_list', { baseUrl, noteId })
    return rows.map((row) => ({
      id: row.id,
      noteId: row.note_id,
      filename: row.filename,
      contentType: row.content_type,
      sizeBytes: row.size_bytes,
      createdAt: row.created_at
    }))
  }

  async noteAttachmentBytes(
    baseUrl: string,
    noteId: string,
    attachmentId: string
  ): Promise<number[]> {
    return this.invoke<number[]>('note_attachment_bytes', {
      baseUrl,
      noteId,
      attachmentId
    })
  }

  async noteAttachmentOpen(
    baseUrl: string,
    noteId: string,
    attachmentId: string
  ): Promise<string> {
    return this.invoke<string>('note_attachment_open', {
      baseUrl,
      noteId,
      attachmentId
    })
  }

  async noteAttachmentUpload(
    baseUrl: string,
    noteId: string,
    path: string
  ): Promise<NoteAttachment> {
    const row = await this.invoke<{
      id: string
      note_id: string
      filename: string
      content_type: string
      size_bytes: number
      created_at: string
    }>('note_attachment_upload', { baseUrl, noteId, path })
    return {
      id: row.id,
      noteId: row.note_id,
      filename: row.filename,
      contentType: row.content_type,
      sizeBytes: row.size_bytes,
      createdAt: row.created_at
    }
  }

  async noteAttachmentDownload(
    baseUrl: string,
    noteId: string,
    attachmentId: string
  ): Promise<string | null> {
    return this.invoke<string | null>('note_attachment_download', {
      baseUrl,
      noteId,
      attachmentId
    })
  }

  async noteAttachmentDelete(
    baseUrl: string,
    noteId: string,
    attachmentId: string
  ): Promise<void> {
    await this.invoke<void>('note_attachment_delete', {
      baseUrl,
      noteId,
      attachmentId
    })
  }

  async pickNoteAttachment(): Promise<string | null> {
    return this.invoke<string | null>('note_attachment_pick')
  }

  async workdayDays(
    baseUrl: string,
    from: string,
    to: string,
    jurisdiction?: string
  ): Promise<WorkdayDay[]> {
    return this.invoke<WorkdayDay[]>('workday_days', {
      baseUrl,
      from,
      to,
      jurisdiction: jurisdiction ?? null
    })
  }

  async workdayOverrideSet(
    baseUrl: string,
    date: string,
    kind: 'holiday' | 'workday',
    jurisdiction?: string
  ): Promise<void> {
    await this.invoke<void>('workday_override_set', {
      baseUrl,
      date,
      kind,
      jurisdiction: jurisdiction ?? null
    })
  }

  async workdayOverrideClear(
    baseUrl: string,
    date: string,
    jurisdiction?: string
  ): Promise<void> {
    await this.invoke<void>('workday_override_clear', {
      baseUrl,
      date,
      jurisdiction: jurisdiction ?? null
    })
  }

  async workdayImport(
    baseUrl: string,
    items: WorkdayImportItem[],
    jurisdiction?: string
  ): Promise<void> {
    await this.invoke<void>('workday_import', {
      baseUrl,
      items,
      jurisdiction: jurisdiction ?? null
    })
  }

  async goalBreakdownPreview(
    baseUrl: string,
    goalId: string,
    guidance?: string
  ): Promise<GoalBreakdownSuggestion[]> {
    const rows = await this.invoke<
      Array<{ title: string; estimate_minutes: number | null; position: number }>
    >('goal_breakdown_preview', {
      baseUrl,
      goalId,
      guidance: guidance ?? null
    })
    return rows.map((row) => ({
      title: row.title,
      estimateMinutes: row.estimate_minutes,
      position: row.position
    }))
  }

  async goalDeleteMilestone(
    baseUrl: string,
    goalId: string,
    milestoneId: string,
    expectedVersion: number
  ): Promise<void> {
    await this.invoke<void>('goal_delete_milestone', {
      baseUrl,
      goalId,
      milestoneId,
      expectedVersion
    })
  }

  async focusPage(
    baseUrl: string,
    input: { limit?: number; taskId?: string | null; cursor?: string | null } = {}
  ): Promise<FocusPage> {
    const page = await this.invoke<{ items: RawFocusSession[]; next_cursor: string | null }>(
      'focus_page',
      {
        baseUrl,
        limit: input.limit ?? 20,
        taskId: input.taskId ?? null,
        cursor: input.cursor ?? null
      }
    )
    return { items: page.items.map(toFocusSession), nextCursor: page.next_cursor }
  }

  async goalDelete(
    baseUrl: string,
    goalId: string,
    expectedVersion: number
  ): Promise<void> {
    await this.invoke<void>('goal_delete', { baseUrl, goalId, expectedVersion })
  }

  async goalReorderMilestones(
    baseUrl: string,
    goalId: string,
    expectedVersion: number,
    milestoneIds: string[]
  ): Promise<Goal> {
    const row = await this.invoke<RawGoal>('goal_reorder_milestones', {
      baseUrl,
      goalId,
      expectedVersion,
      milestoneIds
    })
    return toGoal(row)
  }

  async saveFocusReport(filename: string, content: string): Promise<string> {
    return this.invoke<string>('focus_report_save', { filename, content })
  }

  async saveFocusReportAs(filename: string, content: string): Promise<string | null> {
    return this.invoke<string | null>('focus_report_save_as', { filename, content })
  }

  async exportConflicts(): Promise<string> {
    return this.invoke<string>('export_conflicts')
  }

  async listConflicts(): Promise<ConflictIssue[]> {
    const rows = await this.invoke<
      Array<{
        mutation_id: string
        entity_type: string
        entity_id: string
        server_version: number
        created_at: string
      }>
    >('list_conflicts')
    return rows.map((row) => ({
      mutationId: row.mutation_id,
      entityType: row.entity_type,
      entityId: row.entity_id,
      serverVersion: row.server_version,
      createdAt: row.created_at
    }))
  }

  async resolveConflict(mutationId: string, strategy: ConflictStrategy): Promise<boolean> {
    return this.invoke<boolean>('resolve_conflict', { mutationId, strategy })
  }

  async outboxIssues(): Promise<OutboxIssue[]> {
    const rows = await this.invoke<
      Array<{
        mutation_id: string
        entity_type: string
        entity_id: string
        operation: string
        attempts: number
        last_error: string | null
      }>
    >('outbox_issues')
    return rows.map((row) => ({
      mutationId: row.mutation_id,
      entityType: row.entity_type,
      entityId: row.entity_id,
      operation: row.operation,
      attempts: row.attempts,
      lastError: row.last_error
    }))
  }

  async discardMutation(mutationId: string): Promise<boolean> {
    return this.invoke<boolean>('discard_mutation', { mutationId })
  }

  async outboxStatus(): Promise<{ pending: number; failed: number }> {
    const row = await this.invoke<{ pending: number; failed: number }>('outbox_status')
    return { pending: row.pending, failed: row.failed }
  }

  async upsertHabitLog(input: {
    habitId: string
    logDate: string
    quantity: number
    status: 'done' | 'skipped'
  }): Promise<HabitLog> {
    const row = await this.invoke<RawHabitLog>('upsert_habit_log', {
      habitId: input.habitId,
      logDate: input.logDate,
      quantity: input.quantity,
      status: input.status
    })
    return toHabitLog(row)
  }
}

export function createBridge(): DesktopBridge {
  if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) {
    return new TauriBridge(async <T>(command: string, args?: Record<string, unknown>): Promise<T> => {
      const module = await import('@tauri-apps/api/core')
      return module.invoke<T>(command, args)
    })
  }
  return new MemoryBridge()
}
