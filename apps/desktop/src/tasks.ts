import { ref, type Ref } from 'vue'
import type {
  CreateProjectListInput,
  DesktopBridge,
  NewTagInput,
  ProjectListLayout,
  Step,
  StepUpdate,
  Tag,
  Task,
  TaskList,
  TaskUpdate,
  UpdateProjectListInput
} from './api'
import { isListIconName } from './shared/lib/list-icon'

export interface AddTaskOptions {
  listId?: string
  priority?: number
  startAt?: string | null
  dueAt?: string | null
  dueLocalDate?: string | null
  reminderAt?: string | null
}

export interface TaskStore {
  tasks: Ref<Task[]>
  lists: Ref<TaskList[]>
  loading: Ref<boolean>
  error: Ref<string | null>
  listLoading: Ref<boolean>
  listError: Ref<string | null>
  steps: Ref<Step[]>
  stepLoading: Ref<boolean>
  stepError: Ref<string | null>
  tags: Ref<Tag[]>
  tagLoading: Ref<boolean>
  tagError: Ref<string | null>
  taskTagMap: Ref<Record<string, string[]>>
  refresh: () => Promise<void>
  loadSteps: (taskId: string) => Promise<void>
  clearSteps: () => void
  addStep: (taskId: string, title: string) => Promise<Step | null>
  toggleStep: (step: Step) => Promise<boolean>
  updateStep: (step: Step, patch: StepUpdate) => Promise<boolean>
  deleteStep: (step: Step) => Promise<boolean>
  addTag: (input: Omit<NewTagInput, 'id'>) => Promise<Tag | null>
  setTaskTags: (taskId: string, tagIds: string[]) => Promise<boolean>
  tagsForTask: (taskId: string) => Tag[]
  add: (title: string, options?: string | AddTaskOptions) => Promise<Task | null>
  addList: (input: Omit<CreateProjectListInput, 'id'>) => Promise<TaskList | null>
  updateList: (input: UpdateProjectListInput) => Promise<TaskList | null>
  deleteList: (id: string, expectedVersion: number) => Promise<boolean>
  deleteTask: (task: Task) => Promise<boolean>
  setStatus: (task: Task, status: Task['status']) => Promise<boolean>
  save: (task: Task, patch: TaskUpdate) => Promise<boolean>
  /** Moves the given tasks onto `dueLocalDate` as all-day tasks (clears time/range fields). */
  reschedule: (
    taskIds: readonly string[],
    dueLocalDate: string
  ) => Promise<{ moved: number; failed: number }>
}

function errorCode(error: unknown): string {
  if (typeof error === 'string') return error
  if (error instanceof Error) return error.message
  return ''
}

const LIST_LAYOUTS: ProjectListLayout[] = ['list', 'table', 'card', 'calendar']

function validListColor(color: string | null | undefined): boolean {
  return color == null || /^#[0-9a-fA-F]{6}$/.test(color)
}

function validLocalDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value)
}

function validReminder(value: string): boolean {
  return !Number.isNaN(Date.parse(value))
}

export function createTaskStore(
  bridge: DesktopBridge,
  listId = 'list-inbox',
  newId: () => string = () => crypto.randomUUID()
): TaskStore {
  const tasks = ref<Task[]>([])
  const lists = ref<TaskList[]>([])
  const loading = ref(false)
  const error = ref<string | null>(null)
  const listLoading = ref(false)
  const listError = ref<string | null>(null)
  const steps = ref<Step[]>([])
  const stepLoading = ref(false)
  const stepError = ref<string | null>(null)
  const tags = ref<Tag[]>([])
  const tagLoading = ref(false)
  const tagError = ref<string | null>(null)
  const taskTagMap = ref<Record<string, string[]>>({})
  let activeStepTaskId: string | null = null

  async function refresh(): Promise<void> {
    loading.value = true
    error.value = null
    try {
      const [taskRows, listRows, tagRows, taskTagRows] = await Promise.all([
        bridge.listAllTasks(),
        bridge.listTaskLists(),
        bridge.listTags(),
        bridge.listTaskTags()
      ])
      tasks.value = taskRows
      lists.value = listRows
      tags.value = tagRows
      taskTagMap.value = Object.fromEntries(
        taskTagRows.map((entry) => [entry.taskId, entry.tagIds])
      )
    } catch {
      error.value = 'LOAD_FAILED'
    } finally {
      loading.value = false
    }
  }

  async function add(
    title: string,
    target: string | AddTaskOptions = {}
  ): Promise<Task | null> {
    const trimmed = title.trim()
    if (trimmed.length === 0 || trimmed.length > 500) {
      error.value = 'INVALID_TITLE'
      return null
    }
    const options: AddTaskOptions = typeof target === 'string' ? { listId: target } : target
    const targetListId = options.listId ?? listId
    const priority = options.priority ?? 0
    if (!Number.isInteger(priority) || priority < 0 || priority > 4) {
      error.value = 'INVALID_PRIORITY'
      return null
    }
    const dueLocalDate = options.dueLocalDate ?? null
    const startAt = options.startAt ?? null
    const dueAt = options.dueAt ?? null
    if (dueLocalDate !== null && !validLocalDate(dueLocalDate)) {
      error.value = 'INVALID_DATE'
      return null
    }
    if (startAt !== null && Number.isNaN(Date.parse(startAt))) {
      error.value = 'INVALID_DATE'
      return null
    }
    if (dueAt !== null && Number.isNaN(Date.parse(dueAt))) {
      error.value = 'INVALID_DATE'
      return null
    }
    const reminderAt = options.reminderAt ?? null
    if (reminderAt !== null && !validReminder(reminderAt)) {
      error.value = 'INVALID_REMINDER'
      return null
    }
    loading.value = true
    error.value = null
    try {
      const task = await bridge.createTask({
        id: newId(),
        listId: targetListId,
        title: trimmed,
        priority,
        allDay: dueAt === null && dueLocalDate !== null,
        startAt,
        dueAt,
        dueLocalDate: dueAt !== null ? null : dueLocalDate,
        reminderAt
      })
      tasks.value = [task, ...tasks.value.filter((existing) => existing.id !== task.id)]
      if (!lists.value.some((list) => list.id === task.listId)) {
        lists.value = await bridge.listTaskLists()
      }
      return task
    } catch {
      error.value = 'SAVE_FAILED'
      return null
    } finally {
      loading.value = false
    }
  }

  async function addList(input: Omit<CreateProjectListInput, 'id'>): Promise<TaskList | null> {
    const name = input.name.trim()
    const description = (input.description ?? '').trim()
    const color = input.color?.trim() || null
    const icon = input.icon?.trim() || null
    const layout = input.layout ?? 'list'
    const parentId = input.parentId?.trim() || null
    const sortOrder = input.sortOrder ?? 0
    if (name.length === 0 || name.length > 120 || description.length > 2000) {
      listError.value = 'INVALID_LIST'
      return null
    }
    if (
      !validListColor(color) ||
      (icon !== null && !isListIconName(icon)) ||
      !LIST_LAYOUTS.includes(layout) ||
      !Number.isFinite(sortOrder)
    ) {
      listError.value = 'INVALID_LIST'
      return null
    }
    if (parentId !== null) {
      const parent = lists.value.find((list) => list.id === parentId)
      if (!parent || parent.kind !== 'custom' || parent.parentId !== null) {
        listError.value = 'INVALID_LIST_PARENT'
        return null
      }
    }

    listLoading.value = true
    listError.value = null
    try {
      const created = await bridge.createProjectList({
        id: newId(),
        name,
        description,
        color,
        icon,
        parentId,
        layout,
        sortOrder
      })
      lists.value = [...lists.value.filter((list) => list.id !== created.id), created]
      return created
    } catch (caught) {
      const code = errorCode(caught)
      listError.value =
        code === 'INVALID_LIST' || code === 'INVALID_LIST_PARENT' || code === 'LIST_ID_CONFLICT'
          ? code
          : 'LIST_SAVE_FAILED'
      return null
    } finally {
      listLoading.value = false
    }
  }

  async function updateList(input: UpdateProjectListInput): Promise<TaskList | null> {
    const name = input.name.trim()
    const description = (input.description ?? '').trim()
    const color = input.color?.trim() || null
    const icon = input.icon?.trim() || null
    const layout = input.layout ?? 'list'
    const parentId = input.parentId?.trim() || null
    const sortOrder = input.sortOrder ?? 0
    if (name.length === 0 || name.length > 120 || description.length > 2000 ||
        !validListColor(color) || (icon !== null && !isListIconName(icon)) ||
        !LIST_LAYOUTS.includes(layout) || !Number.isFinite(sortOrder)) {
      listError.value = 'INVALID_LIST'
      return null
    }
    if (parentId !== null) {
      const parent = lists.value.find((list) => list.id === parentId)
      if (!parent || parent.kind !== 'custom' || parent.parentId !== null) {
        listError.value = 'INVALID_LIST_PARENT'
        return null
      }
      if (lists.value.some((list) => list.parentId === input.id)) {
        listError.value = 'LIST_HAS_CHILDREN'
        return null
      }
    }
    listLoading.value = true
    listError.value = null
    try {
      const updated = await bridge.updateProjectList({
        ...input,
        name,
        description,
        color,
        icon,
        parentId,
        layout,
        sortOrder
      })
      lists.value = lists.value.map((list) => (list.id === updated.id ? updated : list))
      return updated
    } catch (caught) {
      const code = errorCode(caught)
      listError.value =
        code === 'INVALID_LIST' || code === 'INVALID_LIST_PARENT' ||
        code === 'LIST_HAS_CHILDREN' || code === 'VERSION_CONFLICT'
          ? code
          : 'LIST_SAVE_FAILED'
      return null
    } finally {
      listLoading.value = false
    }
  }

  async function deleteList(id: string, expectedVersion: number): Promise<boolean> {
    listLoading.value = true
    listError.value = null
    try {
      await bridge.deleteProjectList(id, expectedVersion)
      lists.value = lists.value.filter((list) => list.id !== id)
      return true
    } catch (caught) {
      const code = errorCode(caught)
      listError.value =
        code === 'LIST_NOT_EMPTY' || code === 'LIST_HAS_CHILDREN' ||
        code === 'LIST_INBOX_PROTECTED' || code === 'VERSION_CONFLICT'
          ? code
          : 'LIST_DELETE_FAILED'
      return false
    } finally {
      listLoading.value = false
    }
  }

  async function loadSteps(taskId: string): Promise<void> {
    activeStepTaskId = taskId
    stepLoading.value = true
    stepError.value = null
    try {
      const loaded = await bridge.listSteps(taskId)
      if (activeStepTaskId === taskId) steps.value = loaded
    } catch {
      if (activeStepTaskId === taskId) {
        stepError.value = 'STEP_LOAD_FAILED'
        steps.value = []
      }
    } finally {
      if (activeStepTaskId === taskId) stepLoading.value = false
    }
  }

  function clearSteps(): void {
    activeStepTaskId = null
    steps.value = []
    stepLoading.value = false
    stepError.value = null
  }

  async function addStep(taskId: string, title: string): Promise<Step | null> {
    const trimmed = title.trim()
    if (trimmed.length === 0 || trimmed.length > 500) {
      stepError.value = 'INVALID_STEP_TITLE'
      return null
    }
    stepLoading.value = true
    stepError.value = null
    try {
      const position =
        steps.value.reduce((maximum, step) => Math.max(maximum, step.position), 0) + 1
      const created = await bridge.createStep({
        id: newId(),
        taskId,
        title: trimmed,
        position
      })
      if (activeStepTaskId === taskId) steps.value = [...steps.value, created]
      return created
    } catch {
      stepError.value = 'STEP_SAVE_FAILED'
      return null
    } finally {
      stepLoading.value = false
    }
  }

  async function toggleStep(step: Step): Promise<boolean> {
    stepLoading.value = true
    stepError.value = null
    try {
      const updated = await bridge.updateStep(step.id, step.version, { isDone: !step.isDone })
      steps.value = steps.value.map((existing) => (existing.id === updated.id ? updated : existing))
      return true
    } catch (caught) {
      stepError.value = errorCode(caught) === 'VERSION_CONFLICT' ? 'VERSION_CONFLICT' : 'STEP_SAVE_FAILED'
      return false
    } finally {
      stepLoading.value = false
    }
  }

  async function updateStep(step: Step, patch: StepUpdate): Promise<boolean> {
    stepLoading.value = true
    stepError.value = null
    try {
      const updated = await bridge.updateStep(step.id, step.version, patch)
      steps.value = steps.value.map((existing) => (existing.id === updated.id ? updated : existing))
      return true
    } catch (caught) {
      stepError.value = errorCode(caught) === 'VERSION_CONFLICT' ? 'VERSION_CONFLICT' : 'STEP_SAVE_FAILED'
      return false
    } finally {
      stepLoading.value = false
    }
  }

  async function deleteStep(step: Step): Promise<boolean> {
    stepLoading.value = true
    stepError.value = null
    try {
      await bridge.deleteStep(step.id, step.version)
      steps.value = steps.value.filter((existing) => existing.id !== step.id)
      return true
    } catch (caught) {
      stepError.value = errorCode(caught) === 'VERSION_CONFLICT' ? 'VERSION_CONFLICT' : 'STEP_SAVE_FAILED'
      return false
    } finally {
      stepLoading.value = false
    }
  }

  async function addTag(input: Omit<NewTagInput, 'id'>): Promise<Tag | null> {
    const name = input.name.trim()
    if (name.length === 0 || name.length > 60) {
      tagError.value = 'INVALID_TAG_NAME'
      return null
    }
    if (input.description.trim().length > 2000) {
      tagError.value = 'INVALID_TAG_DESCRIPTION'
      return null
    }
    if (!/^#[0-9a-fA-F]{6}$/.test(input.color)) {
      tagError.value = 'INVALID_TAG_COLOR'
      return null
    }
    tagLoading.value = true
    tagError.value = null
    try {
      const created = await bridge.createTag({
        id: newId(),
        name,
        description: input.description.trim(),
        color: input.color
      })
      tags.value = [...tags.value.filter((tag) => tag.id !== created.id), created].sort((left, right) =>
        left.name.localeCompare(right.name, 'zh')
      )
      return created
    } catch (caught) {
      const code = errorCode(caught)
      tagError.value =
        code === 'TAG_NAME_CONFLICT'
          ? 'TAG_NAME_CONFLICT'
          : code === 'INVALID_TAG'
            ? 'INVALID_TAG'
            : 'TAG_SAVE_FAILED'
      return null
    } finally {
      tagLoading.value = false
    }
  }

  async function setTaskTags(taskId: string, tagIds: string[]): Promise<boolean> {
    const unique = [...new Set(tagIds)].filter((tagId) =>
      tags.value.some((tag) => tag.id === tagId)
    )
    try {
      await bridge.setTaskTags(taskId, unique)
      taskTagMap.value = { ...taskTagMap.value, [taskId]: unique }
      return true
    } catch {
      tagError.value = 'TAG_SAVE_FAILED'
      return false
    }
  }

  function tagsForTask(taskId: string): Tag[] {
    const selected = new Set(taskTagMap.value[taskId] ?? [])
    return tags.value.filter((tag) => selected.has(tag.id))
  }

  async function save(task: Task, patch: TaskUpdate): Promise<boolean> {
    const next: TaskUpdate = {}
    if (patch.title !== undefined) {
      const trimmed = patch.title.trim()
      if (trimmed.length === 0 || trimmed.length > 500) {
        error.value = 'INVALID_TITLE'
        return false
      }
      if (trimmed !== task.title) next.title = trimmed
    }
    if (patch.description !== undefined) {
      if (patch.description.length > 20000) {
        error.value = 'INVALID_DESCRIPTION'
        return false
      }
      if (patch.description !== task.description) next.description = patch.description
    }
    if (patch.status !== undefined && patch.status !== task.status) next.status = patch.status
    if (patch.priority !== undefined) {
      if (!Number.isInteger(patch.priority) || patch.priority < 0 || patch.priority > 4) {
        error.value = 'INVALID_PRIORITY'
        return false
      }
      if (patch.priority !== task.priority) next.priority = patch.priority
    }
    if (patch.listId !== undefined && patch.listId !== task.listId) {
      if (!lists.value.some((list) => list.id === patch.listId)) {
        error.value = 'INVALID_LIST'
        return false
      }
      next.listId = patch.listId
    }
    if (patch.allDay !== undefined && patch.allDay !== task.allDay) {
      next.allDay = patch.allDay
    }
    if (patch.startAt !== undefined) {
      if (patch.startAt !== null && Number.isNaN(Date.parse(patch.startAt))) {
        error.value = 'INVALID_DATE'
        return false
      }
      if (patch.startAt !== task.startAt) next.startAt = patch.startAt
    }
    if (patch.dueAt !== undefined) {
      if (patch.dueAt !== null && Number.isNaN(Date.parse(patch.dueAt))) {
        error.value = 'INVALID_DATE'
        return false
      }
      if (patch.dueAt !== task.dueAt) {
        next.dueAt = patch.dueAt
        if (patch.dueAt !== null) {
          next.dueLocalDate = null
          next.allDay = false
        }
      }
    }
    if (patch.dueLocalDate !== undefined) {
      if (patch.dueLocalDate !== null && !validLocalDate(patch.dueLocalDate)) {
        error.value = 'INVALID_DATE'
        return false
      }
      if (patch.dueLocalDate !== task.dueLocalDate) {
        next.dueLocalDate = patch.dueLocalDate
        if (patch.dueLocalDate !== null) {
          next.allDay = true
          next.startAt = null
          next.dueAt = null
        }
      }
    }
    if (patch.reminderAt !== undefined) {
      if (patch.reminderAt !== null && !validReminder(patch.reminderAt)) {
        error.value = 'INVALID_REMINDER'
        return false
      }
      if (patch.reminderAt !== task.reminderAt) next.reminderAt = patch.reminderAt
    }
    if (Object.keys(next).length === 0) {
      error.value = null
      return true
    }
    loading.value = true
    error.value = null
    try {
      const updated = await bridge.updateTask(task.id, task.version, next)
      tasks.value = tasks.value.map((existing) => (existing.id === updated.id ? updated : existing))
      return true
    } catch (caught) {
      const code = errorCode(caught)
      error.value =
        code === 'VERSION_CONFLICT' || code === 'INVALID_TITLE' || code === 'INVALID_PRIORITY' ||
        code === 'INVALID_DESCRIPTION' || code === 'INVALID_LIST' || code === 'INVALID_DATE' ||
        code === 'INVALID_REMINDER'
          ? code
          : 'SAVE_FAILED'
      return false
    } finally {
      loading.value = false
    }
  }

  async function deleteTask(task: Task): Promise<boolean> {
    loading.value = true
    error.value = null
    try {
      await bridge.deleteTask(task.id, task.version)
      tasks.value = tasks.value.filter((existing) => existing.id !== task.id)
      if (activeStepTaskId === task.id) clearSteps()
      if (task.id in taskTagMap.value) {
        const nextTags = { ...taskTagMap.value }
        delete nextTags[task.id]
        taskTagMap.value = nextTags
      }
      return true
    } catch (caught) {
      error.value = errorCode(caught) === 'VERSION_CONFLICT' ? 'VERSION_CONFLICT' : 'DELETE_FAILED'
      return false
    } finally {
      loading.value = false
    }
  }

  async function setStatus(task: Task, status: Task['status']): Promise<boolean> {
    loading.value = true
    error.value = null
    try {
      const updated = await bridge.updateTaskStatus(task.id, task.version, status)
      tasks.value = tasks.value.map((existing) => (existing.id === updated.id ? updated : existing))
      return true
    } catch (caught) {
      error.value = errorCode(caught) === 'VERSION_CONFLICT' ? 'VERSION_CONFLICT' : 'SAVE_FAILED'
      return false
    } finally {
      loading.value = false
    }
  }

  async function reschedule(
    taskIds: readonly string[],
    dueLocalDate: string
  ): Promise<{ moved: number; failed: number }> {
    if (!validLocalDate(dueLocalDate)) {
      error.value = 'INVALID_DATE'
      return { moved: 0, failed: taskIds.length }
    }
    let moved = 0
    let failed = 0
    let lastFailure: string | null = null
    for (const id of new Set(taskIds)) {
      const task = tasks.value.find((item) => item.id === id)
      if (!task) continue
      const ok = await save(task, { dueLocalDate })
      if (ok) {
        moved += 1
      } else {
        failed += 1
        lastFailure = error.value ?? 'SAVE_FAILED'
      }
    }
    if (failed > 0) error.value = lastFailure ?? 'SAVE_FAILED'
    return { moved, failed }
  }

  return {
    tasks,
    lists,
    loading,
    error,
    listLoading,
    listError,
    steps,
    stepLoading,
    stepError,
    tags,
    tagLoading,
    tagError,
    taskTagMap,
    refresh,
    loadSteps,
    clearSteps,
    addStep,
    toggleStep,
    updateStep,
    deleteStep,
    addTag,
    setTaskTags,
    tagsForTask,
    add,
    addList,
    updateList,
    deleteList,
    deleteTask,
    setStatus,
    save,
    reschedule
  }
}