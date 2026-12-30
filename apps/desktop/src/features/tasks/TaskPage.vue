<script setup lang="ts">
import {
  AlarmClock,
  ArrowDownWideNarrow,
  ArrowUp,
  Bell,
  CalendarClock,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  Loader2,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  X
} from '@lucide/vue'
import { useMediaQuery } from '@vueuse/core'
import { computed, nextTick, onMounted, onUnmounted, ref, watch, type Component } from 'vue'
import { useShellStore } from '../../app/shell-store'
import { useWorkspaceStore } from '../../app/workspace'
import type { ProjectListLayout, Step, StepUpdate, Tag, Task, TaskList, TaskUpdate } from '../../api'
import ConfirmDialog from '../../shared/components/ConfirmDialog.vue'
import EmptyState from '../../shared/components/EmptyState.vue'
import DropdownSelect from '../../shared/components/ui/DropdownSelect.vue'
import Input from '../../shared/components/ui/Input.vue'
import { cn } from '../../shared/lib/cn'
import { listColor } from '../../shared/lib/list-color'
import { listIconComponent } from '../../shared/lib/list-icon'
import {
  filterTasks,
  formatTaskClock,
  formatTaskDate,
  INBOX_LIST_ID,
  isTaskOverdue,
  localDateInZone,
  taskDueDate,
  taskScheduleLabel,
  taskTodoDate,
  viewTitle,
  type TaskViewQuery
} from '../../task-views'
import { tagChipStyle } from '../../shared/lib/tag-color'
import SchedulePicker from './SchedulePicker.vue'
import PriorityBadge from './PriorityBadge.vue'
import PriorityMenu from './PriorityMenu.vue'
import TaskDetail from './TaskDetail.vue'
import TagPicker from '../tags/TagPicker.vue'
import TaskStatusButton from './TaskStatusButton.vue'

const shell = useShellStore()
const workspace = useWorkspaceStore()
const narrow = useMediaQuery('(max-width: 900px)')
const draft = ref('')
const titleInput = ref<{ focus: () => void } | null>(null)
const composerListId = ref(INBOX_LIST_ID)
const composerSchedule = ref<{
  date: string
  startAt: string | null
  dueAt: string | null
}>({ date: '', startAt: null, dueAt: null })
const composerReminderAt = ref<string | null>(null)
const schedulePickerRef = ref<{ open: () => void } | null>(null)
const composerReminderInstant = computed(
  () => composerSchedule.value.startAt ?? composerSchedule.value.dueAt
)
const composerCanRemind = computed(() => composerReminderInstant.value !== null)
const composerReminderConfirmed = computed(() => composerReminderAt.value !== null)
const composerPriority = ref(0)
const composerTagIds = ref<string[]>([])
const composerExpanded = ref(false)
const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
const now = new Date()
const dateLabel = `${new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric' }).format(now)} · ${new Intl.DateTimeFormat('zh-CN', { weekday: 'short' }).format(now)}`
const todayIso = localDateInZone(now, timeZone)
composerSchedule.value = { date: todayIso, startAt: null, dueAt: null }

const splitContainer = ref<HTMLElement | null>(null)
const detailWidth = ref(readStoredWidth('planna.detailWidth', 480, 320, 760))
watch(detailWidth, (value) => {
  try {
    localStorage.setItem('planna.detailWidth', String(Math.round(value)))
  } catch {
    // Width remains in memory when storage is unavailable.
  }
})

function readStoredWidth(key: string, fallback: number, minimum: number, maximum: number): number {
  try {
    const stored = localStorage.getItem(key)
    if (stored !== null) {
      const raw = Number(stored)
      if (Number.isFinite(raw)) return Math.min(Math.max(raw, minimum), maximum)
    }
  } catch {
    // Ignore unavailable storage.
  }
  return fallback
}

function clampDetailWidth(): void {
  const container = splitContainer.value
  if (!container) return
  const maximum = Math.max(320, container.clientWidth - 280)
  if (detailWidth.value > maximum) detailWidth.value = maximum
}

onMounted(() => window.addEventListener('resize', clampDetailWidth))
onUnmounted(() => window.removeEventListener('resize', clampDetailWidth))

function startDetailResize(event: PointerEvent): void {
  event.preventDefault()
  const container = splitContainer.value
  if (!container) return
  const startX = event.clientX
  const startWidth = detailWidth.value
  const maximum = Math.max(320, container.clientWidth - 280)
  document.body.style.cursor = 'col-resize'
  document.body.style.userSelect = 'none'
  const onMove = (moveEvent: PointerEvent): void => {
    const next = startWidth - (moveEvent.clientX - startX)
    detailWidth.value = Math.min(Math.max(320, next), maximum)
  }
  const onUp = (): void => {
    document.body.style.cursor = ''
    document.body.style.userSelect = ''
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
  }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
}
const GROUP_DEFS: Array<{
  status: 'todo' | 'done'
  label: string
  icon: Component
  iconClass: string
}> = [
  { status: 'todo', label: '待办事项', icon: CircleDashed, iconClass: 'text-[var(--text-muted)]' },
  { status: 'done', label: '已完成', icon: CircleCheck, iconClass: 'text-[var(--success)]' }
]
const collapsedGroups = ref<Record<string, boolean>>({})

const activeProject = computed<TaskList | null>(() => {
  if (shell.taskView !== 'list' || !shell.taskListId) return null
  return workspace.lists.find((list) => list.id === shell.taskListId) ?? null
})
const activeLayout = computed<ProjectListLayout>(() => activeProject.value?.layout ?? 'list')
const activeProjectColor = computed(() =>
  activeProject.value ? activeProject.value.color ?? listColor(activeProject.value.id) : ''
)
const listName = computed(() => workspace.lists.find((list) => list.id === shell.taskListId)?.name)
const activeTag = computed<Tag | null>(() =>
  shell.tagFilter ? workspace.tags.find((tag) => tag.id === shell.tagFilter) ?? null : null
)
const heading = computed(() => activeTag.value?.name ?? viewTitle(shell.taskView, listName.value))
const selected = computed(
  () => workspace.taskItems.find((task) => task.id === shell.selectedTaskId) ?? null
)
const showList = computed(() => !narrow.value || !selected.value)

watch(
  selected,
  async (task) => {
    if (!task) return
    await nextTick()
    clampDetailWidth()
  },
  { immediate: true }
)

type ListOption = Pick<TaskList, 'id' | 'name' | 'parentId'>

const listOptions = computed<ListOption[]>(() => {
  const custom = workspace.lists.filter((list) => list.kind === 'custom')
  const byOrder = (left: TaskList, right: TaskList): number =>
    left.sortOrder - right.sortOrder || left.name.localeCompare(right.name, 'zh')
  const ordered: TaskList[] = []
  for (const parent of custom.filter((list) => list.parentId === null).sort(byOrder)) {
    ordered.push(parent)
    ordered.push(...custom.filter((list) => list.parentId === parent.id).sort(byOrder))
  }
  for (const list of custom) {
    if (!ordered.some((candidate) => candidate.id === list.id)) ordered.push(list)
  }
  const options = [...workspace.lists.filter((list) => list.kind === 'inbox'), ...ordered]
  return options.length > 0 ? options : [{ id: INBOX_LIST_ID, name: '收集箱', parentId: null }]
})

function listLabel(list: ListOption): string {
  return list.parentId ? `— ${list.name}` : list.name
}

const composerListOptions = computed(() =>
  listOptions.value.map((list) => {
    const stored = workspace.lists.find((candidate) => candidate.id === list.id)
    return {
      value: list.id,
      label: listLabel(list),
      swatch:
        list.parentId === null && stored?.kind === 'custom'
          ? stored.color ?? listColor(stored.id)
          : null
    }
  })
)

function viewQuery(): TaskViewQuery {
  return {
    view: shell.taskView,
    listId: shell.taskListId,
    timeZone,
    now: new Date(),
    query: shell.query,
    status: 'all'
  }
}

const listed = computed(() => filterTasks(workspace.taskItems, viewQuery()))
const visibleListed = computed(() =>
  listed.value
    .filter((task) => task.status !== 'archived')
    .filter(
      (task) =>
        !shell.tagFilter ||
        (workspace.taskTagMap[task.id] ?? []).includes(shell.tagFilter)
    )
)
const selectedTagIds = computed(() =>
  selected.value ? workspace.taskTagMap[selected.value.id] ?? [] : []
)

function overdueSortValue(task: Task): number {
  if (task.dueAt) {
    const instant = Date.parse(task.dueAt)
    if (!Number.isNaN(instant)) return instant
  }
  const due = taskDueDate(task, timeZone)
  if (!due) return 0
  const [year = 0, month = 0, day = 0] = due.split('-').map(Number)
  return new Date(year, month - 1, day).getTime()
}

const overdueTasks = computed<Task[]>(() => {
  if (shell.taskView !== 'today' && shell.taskView !== 'next7') return []
  return workspace.taskItems
    .filter((task) => isTaskOverdue(task, timeZone, now))
    .sort(
      (left, right) =>
        overdueSortValue(left) - overdueSortValue(right) ||
        left.title.localeCompare(right.title, 'zh')
    )
})

const overdueTaskIds = computed(() => new Set(overdueTasks.value.map((task) => task.id)))
const rescheduleConfirmOpen = ref(false)
const reschedulingOverdue = ref(false)
const deleteTarget = ref<Task | null>(null)
const deletingTask = ref(false)

function askRescheduleOverdue(): void {
  if (overdueTasks.value.length === 0 || reschedulingOverdue.value) return
  rescheduleConfirmOpen.value = true
}

async function rescheduleOverdue(): Promise<void> {
  if (reschedulingOverdue.value) return
  const taskIds = overdueTasks.value.map((task) => task.id)
  rescheduleConfirmOpen.value = false
  if (taskIds.length === 0) return
  reschedulingOverdue.value = true
  try {
    await workspace.rescheduleTasks(taskIds, localDateInZone(new Date(), timeZone))
  } finally {
    reschedulingOverdue.value = false
  }
}
const viewTaskCount = computed(() => {
  const visibleIds = new Set(visibleListed.value.map((task) => task.id))
  return (
    visibleListed.value.length +
    overdueTasks.value.filter((task) => !visibleIds.has(task.id)).length
  )
})

interface TaskGroup {
  status: string
  label: string
  icon?: Component
  iconClass?: string
  tasks: Task[]
}

function dateGroupLabel(date: string): string {
  return formatTaskDate(date, localDateInZone(new Date(), timeZone))
}

const groups = computed<TaskGroup[]>(() => {
  const overdueGroup: TaskGroup = {
    status: 'overdue',
    label: '逾期',
    icon: CircleAlert,
    iconClass: 'text-[var(--danger)]',
    tasks: overdueTasks.value
  }
  if (shell.taskView === 'next7' || shell.taskView === 'all') {
    const byDate = new Map<string, Task[]>()
    const undated: Task[] = []
    for (const task of visibleListed.value) {
      if (task.status === 'done') continue
      if (shell.taskView === 'next7' && overdueTaskIds.value.has(task.id)) continue
      const date = taskTodoDate(task, timeZone)
      if (!date) {
        undated.push(task)
        continue
      }
      const values = byDate.get(date) ?? []
      values.push(task)
      byDate.set(date, values)
    }
    const dateGroups: TaskGroup[] = [...byDate.entries()]
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
      .map(([date, tasks]) => ({
        status: `date:${date}`,
        label: dateGroupLabel(date),
        tasks
      }))
    const done = visibleListed.value.filter((task) => task.status === 'done')
    return [
      ...(shell.taskView === 'next7' && overdueTasks.value.length > 0 ? [overdueGroup] : []),
      ...dateGroups,
      ...(undated.length > 0
        ? [
            {
              status: 'undated',
              label: '未安排',
              tasks: undated
            }
          ]
        : []),
      {
        status: 'done',
        label: '已完成',
        icon: CircleCheck,
        iconClass: 'text-[var(--success)]',
        tasks: done
      }
    ]
  }
  const standardGroups = GROUP_DEFS.map((definition) => ({
    ...definition,
    tasks: visibleListed.value.filter((task) =>
      definition.status === 'done'
        ? task.status === 'done'
        : task.status !== 'done' && !overdueTaskIds.value.has(task.id)
    )
  }))
  return shell.taskView === 'today' && overdueTasks.value.length > 0
    ? [overdueGroup, ...standardGroups]
    : standardGroups
})

const calendarCursor = ref(new Date(now.getFullYear(), now.getMonth(), 1))
const calendarWeekdays = ['一', '二', '三', '四', '五', '六', '日']
const calendarMonthLabel = computed(() =>
  new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long' }).format(calendarCursor.value)
)
const calendarCells = computed(() => {
  const first = calendarCursor.value
  const offset = (first.getDay() + 6) % 7
  const start = new Date(first.getFullYear(), first.getMonth(), 1 - offset)
  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index)
    const iso = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
    return {
      date: iso,
      day: date.getDate(),
      inMonth: date.getMonth() === first.getMonth(),
      isToday: iso === todayIso,
      tasks: visibleListed.value.filter((task) => taskTodoDate(task, timeZone) === iso)
    }
  })
})
const calendarHasTasks = computed(() => calendarCells.value.some((cell) => cell.tasks.length > 0))
const calendarScheduledCount = computed(() =>
  calendarCells.value.reduce((total, cell) => total + cell.tasks.length, 0)
)
const unscheduledTasks = computed(() =>
  visibleListed.value.filter((task) => taskTodoDate(task, timeZone) === null)
)

function shiftCalendar(delta: number): void {
  const cursor = calendarCursor.value
  calendarCursor.value = new Date(cursor.getFullYear(), cursor.getMonth() + delta, 1)
}

function resetCalendar(): void {
  calendarCursor.value = new Date(now.getFullYear(), now.getMonth(), 1)
}

const stepErrorText = computed(() => {
  switch (workspace.stepError) {
    case 'STEP_LOAD_FAILED':
      return '暂时读不到子任务'
    case 'INVALID_STEP_TITLE':
      return '子任务标题需要 1 到 500 个字'
    case 'STEP_SAVE_FAILED':
      return '子任务没有保存成功'
    case 'VERSION_CONFLICT':
      return '这个子任务刚被改过，请再试一次'
    default:
      return ''
  }
})

const errorText = computed(() => {
  switch (workspace.taskError) {
    case 'LOAD_FAILED':
      return '暂时读不到本地任务'
    case 'SAVE_FAILED':
      return '没有保存成功'
    case 'INVALID_TITLE':
      return '标题需要 1 到 500 个字'
    case 'INVALID_DESCRIPTION':
      return '描述最多 20000 个字'
    case 'INVALID_PRIORITY':
      return '优先级不正确'
    case 'INVALID_LIST':
      return '选择的清单不存在'
    case 'INVALID_DATE':
      return '日期格式不正确'
    case 'INVALID_REMINDER':
      return '提醒时间格式不正确'
    case 'VERSION_CONFLICT':
      return '这条任务刚被改过，请再试一次'
    case 'DELETE_FAILED':
      return '没有删除成功'
    default:
      return ''
  }
})

const emptyTitle = computed(() => {
  if (shell.query.trim() !== '') return '没有匹配的任务'
  if (activeTag.value) return `「${activeTag.value.name}」下还没有任务`
  if (shell.taskView === 'today') return '今天还没有任务'
  if (shell.taskView === 'inbox') return '收集箱是空的'
  return '这个视图里还没有任务'
})

const emptyDescription = computed(() => {
  if (shell.query.trim() !== '') return '换个关键词，或从命令面板搜索。'
  if (shell.taskView === 'today') return '保持专注，或者先记下一件要做的事。'
  if (shell.taskView === 'inbox') return '随时把想法丢进来，稍后再整理。'
  return '新建一个任务，让它出现在这里。'
})

function isGroupCollapsed(status: string): boolean {
  return collapsedGroups.value[status] === true
}

function toggleGroup(status: string): void {
  collapsedGroups.value = {
    ...collapsedGroups.value,
    [status]: !collapsedGroups.value[status]
  }
}

function listNameFor(task: Task): string {
  return workspace.lists.find((list) => list.id === task.listId)?.name ?? task.listId
}

function listSwatch(task: Task): string {
  const list = workspace.lists.find((candidate) => candidate.id === task.listId)
  return list?.color ?? listColor(task.listId)
}

function taskListIcon(task: Task): string | null {
  return workspace.lists.find((list) => list.id === task.listId)?.icon ?? null
}

function listColorForTask(task: Task): string | null {
  const list = workspace.lists.find((candidate) => candidate.id === task.listId)
  if (!list || list.kind === 'inbox') return null
  return list.color ?? listColor(list.id)
}

function listChipStyle(task: Task): Record<string, string> {
  const color = listColorForTask(task)
  if (!color) return {}
  return {
    backgroundColor: `color-mix(in srgb, ${color} 16%, transparent)`,
    color: `color-mix(in srgb, ${color} 72%, var(--text))`,
    borderColor: `color-mix(in srgb, ${color} 24%, transparent)`
  }
}

function statusLabel(status: Task['status']): string {
  return status === 'done' ? '已完成' : '待办'
}

function statusDotClass(status: Task['status']): string {
  return status === 'done' ? 'bg-[var(--success)]' : 'bg-[var(--text-muted)]'
}

function scheduleLabel(task: Task): string {
  return taskScheduleLabel(task, timeZone)
}

function reminderLabel(task: Task): string {
  const clock = formatTaskClock(task.reminderAt)
  return clock === '' ? '已设置提醒' : `提醒：${clock}`
}

function isOverdue(task: Task): boolean {
  return isTaskOverdue(task, timeZone, now)
}

async function toggle(task: Task): Promise<void> {
  await workspace.setTaskStatus(task, task.status === 'done' ? 'todo' : 'done')
}

function defaultComposerListId(): string {
  if (shell.taskView === 'list' && shell.taskListId) {
    return workspace.lists.some((list) => list.id === shell.taskListId)
      ? shell.taskListId
      : INBOX_LIST_ID
  }
  return INBOX_LIST_ID
}

function defaultComposerTagIds(): string[] {
  const tagId = shell.tagFilter
  return tagId && workspace.tags.some((tag) => tag.id === tagId) ? [tagId] : []
}

function resetComposer(): void {
  composerListId.value = defaultComposerListId()
  composerSchedule.value = { date: todayIso, startAt: null, dueAt: null }
  composerReminderAt.value = null
  composerPriority.value = 0
  composerTagIds.value = defaultComposerTagIds()
  composerExpanded.value = false
}

async function expandComposer(): Promise<void> {
  if (composerExpanded.value) return
  composerListId.value = defaultComposerListId()
  composerTagIds.value = defaultComposerTagIds()
  composerExpanded.value = true
  await nextTick()
  titleInput.value?.focus()
}

function closeComposer(): void {
  composerExpanded.value = false
}

function onComposerSchedule(value: {
  date: string
  startAt: string | null
  dueAt: string | null
}): void {
  composerSchedule.value = value
  const instant = value.startAt ?? value.dueAt
  if (composerReminderAt.value !== null && composerReminderAt.value !== instant) {
    composerReminderAt.value = null
  }
}

function toggleComposerReminder(): void {
  if (!composerCanRemind.value) {
    schedulePickerRef.value?.open()
    return
  }
  composerReminderAt.value = composerReminderConfirmed.value
    ? null
    : composerReminderInstant.value
}

async function submit(): Promise<void> {
  if (draft.value.trim() === '' || workspace.taskLoading) return
  const schedule = composerSchedule.value
  const hasTime = schedule.dueAt !== null
  const created = await workspace.addTask(draft.value, {
    listId: composerListId.value || INBOX_LIST_ID,
    startAt: schedule.startAt,
    dueAt: schedule.dueAt,
    dueLocalDate: hasTime ? null : schedule.date || null,
    reminderAt: composerReminderAt.value,
    priority: composerPriority.value
  })
  if (!created) return
  if (composerTagIds.value.length > 0) {
    await workspace.setTaskTags(created.id, composerTagIds.value)
  }
  draft.value = ''
  composerPriority.value = 0
  composerTagIds.value = defaultComposerTagIds()
  composerSchedule.value = { date: todayIso, startAt: null, dueAt: null }
  composerReminderAt.value = null
  composerExpanded.value = false
  if (filterTasks([created], viewQuery()).length === 0) {
    shell.selectTaskMenu(created.listId === INBOX_LIST_ID ? 'inbox' : `list:${created.listId}`)
  }
}

let updateQueue: TaskUpdate = {}
let updateTimer: ReturnType<typeof setTimeout> | null = null
let updateSaving = false

function scheduleQueueFlush(delay = 0): void {
  if (updateTimer !== null) clearTimeout(updateTimer)
  updateTimer = setTimeout(() => {
    void flushTaskUpdate()
  }, delay)
}

function queueTaskUpdate(patch: TaskUpdate): void {
  updateQueue = { ...updateQueue, ...patch }
  scheduleQueueFlush()
}

async function flushTaskUpdate(): Promise<void> {
  updateTimer = null
  if (updateSaving) {
    scheduleQueueFlush(50)
    return
  }
  const task = selected.value
  if (!task) {
    updateQueue = {}
    return
  }
  const patch = updateQueue
  updateQueue = {}
  updateSaving = true
  await workspace.saveTask(task, patch)
  updateSaving = false
  if (Object.keys(updateQueue).length > 0) scheduleQueueFlush()
}

function updateTaskTags(tagIds: string[]): void {
  if (!selected.value) return
  void workspace.setTaskTags(selected.value.id, tagIds)
}

function addStep(title: string): void {
  if (!selected.value) return
  void workspace.addStep(selected.value.id, title)
}

function toggleStep(step: Step): void {
  void workspace.toggleStep(step)
}

function updateStep(step: Step, patch: StepUpdate): void {
  void workspace.updateStep(step, patch)
}

function deleteStep(step: Step): void {
  void workspace.deleteStep(step)
}

function closeDetail(): void {
  updateQueue = {}
  if (updateTimer !== null) {
    clearTimeout(updateTimer)
    updateTimer = null
  }
  deleteTarget.value = null
  workspace.clearSteps()
  shell.selectTask(null)
}

function askDeleteTask(): void {
  if (!selected.value || deletingTask.value) return
  deleteTarget.value = selected.value
}

function cancelDeleteTask(): void {
  if (deletingTask.value) return
  deleteTarget.value = null
}

async function confirmDeleteTask(): Promise<void> {
  const task = deleteTarget.value
  if (!task || deletingTask.value) return
  deletingTask.value = true
  updateQueue = {}
  if (updateTimer !== null) {
    clearTimeout(updateTimer)
    updateTimer = null
  }
  try {
    const removed = await workspace.deleteTask(task)
    deleteTarget.value = null
    if (removed) closeDetail()
  } finally {
    deletingTask.value = false
  }
}

watch(
  () => shell.composerOpen,
  async (open) => {
    if (!open) {
      composerExpanded.value = false
      return
    }
    resetComposer()
    await nextTick()
    titleInput.value?.focus()
  },
  { immediate: true }
)

watch(
  () => [shell.taskView, shell.taskListId, shell.tagFilter] as const,
  () => {
    composerListId.value = defaultComposerListId()
    composerTagIds.value = defaultComposerTagIds()
  }
)

watch(
  () => selected.value?.id ?? null,
  (taskId) => {
    updateQueue = {}
    if (updateTimer !== null) {
      clearTimeout(updateTimer)
      updateTimer = null
    }
    if (taskId) void workspace.loadSteps(taskId)
    else workspace.clearSteps()
  },
  { immediate: true }
)

watch(
  () => workspace.taskItems.map((task) => task.id).join('\n'),
  () => {
    if (!workspace.booted || !shell.selectedTaskId) return
    if (!workspace.taskItems.some((task) => task.id === shell.selectedTaskId)) {
      workspace.clearSteps()
      shell.selectTask(null)
    }
  }
)
</script>

<template>
  <section class="flex h-full min-h-0 flex-col" aria-labelledby="task-heading">


    <div ref="splitContainer" class="flex min-h-0 flex-1">
      <div
        v-show="showList"
        class="flex min-h-0 min-w-0 flex-1 flex-col bg-[var(--panel)]"
      >
        <div
          class="shrink-0 border-b border-[var(--border)] px-4 pt-0 pb-2.5"
          data-tauri-drag-region="deep"
        >
          <div class="flex min-w-0 items-center gap-2">
            <button
              type="button"
              class="grid size-7 shrink-0 place-items-center rounded-md text-[var(--text-secondary)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
              :aria-label="shell.sidebarCollapsed ? '展开左栏' : '收起左栏'"
              :aria-expanded="!shell.sidebarCollapsed"
              :title="shell.sidebarCollapsed ? '展开左栏' : '收起左栏'"
              @click="shell.toggleSidebar()"
            >
              <component
                :is="shell.sidebarCollapsed ? PanelLeftOpen : PanelLeftClose"
                :size="16"
                aria-hidden="true"
              />
            </button>
            <span
              v-if="activeProject"
              class="size-2 shrink-0 rounded-full"
              :style="{ backgroundColor: activeProjectColor }"
              aria-hidden="true"
            />
            <h1 id="task-heading" class="m-0 truncate text-[17px] font-semibold tracking-[-0.01em]">
              {{ heading }}
            </h1>
            <span
              class="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] font-medium tabular-nums text-[var(--text-muted)]"
            >
              {{ viewTaskCount }}
            </span>
          </div>
          <p class="mt-1 mb-0 text-[11px] text-[var(--text-muted)]">
            {{ dateLabel }}
            <template v-if="activeProject?.description"> · {{ activeProject.description }}</template>
          </p>
        </div>
        <form
        class="shrink-0 px-3 pt-3"
        @submit.prevent="submit"
      >
        <div
          :class="
            cn(
              'rounded-2xl border bg-[var(--panel)] transition-[border-color,box-shadow]',
              composerExpanded
                ? 'border-[var(--border-strong)] shadow-[var(--shadow-sm)]'
                : 'border-[var(--border)] shadow-[var(--shadow-xs)]'
            )
          "
        >
          <div v-if="!composerExpanded" class="relative">
            <Plus
              class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[var(--text-soft)]"
              :size="15"
              aria-hidden="true"
            />
            <Input
              id="task-title"
              ref="titleInput"
              v-model="draft"
              class="h-11 border-0 bg-transparent pr-3 pl-9 text-[13px] shadow-none focus:border-transparent focus:shadow-none"
              type="text"
              maxlength="500"
              placeholder="准备做的事，按 Enter 添加"
              autocomplete="off"
              @click="expandComposer"
            />
          </div>
          <template v-else>
            <div class="px-2.5 pt-1.5">
              <Input
                id="task-title"
                ref="titleInput"
                v-model="draft"
                class="h-9 border-0 bg-transparent px-1 text-[14px] shadow-none focus:border-transparent focus:shadow-none"
                type="text"
                maxlength="500"
                placeholder="准备做的事，按 Enter 添加"
                autocomplete="off"
              />
            </div>
            <div class="flex flex-wrap items-center gap-1.5 px-2.5 pb-2.5">
              <DropdownSelect
                :model-value="composerListId"
                :options="composerListOptions"
                variant="chip"
                leading-icon="inbox"
                aria-label="清单"
                @update:model-value="composerListId = $event"
              />
              <SchedulePicker
                ref="schedulePickerRef"
                :date="composerSchedule.date"
                :start-at="composerSchedule.startAt"
                :due-at="composerSchedule.dueAt"
                variant="chip"
                placeholder="日期"
                aria-label="任务日期"
                @change="onComposerSchedule"
              />
              <button
                type="button"
                :class="
                  cn(
                    'inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[11px] transition-colors',
                    composerReminderConfirmed
                      ? 'border-transparent bg-[color-mix(in_srgb,var(--accent)_12%,transparent)] text-[var(--accent)]'
                      : composerCanRemind
                        ? 'border-[var(--border)] bg-[var(--panel)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--fill)]'
                        : 'border-dashed border-[var(--border)] bg-transparent text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text-secondary)]'
                  )
                "
                :aria-pressed="composerReminderConfirmed"
                :title="
                  composerCanRemind
                    ? composerReminderConfirmed
                      ? '取消提醒'
                      : '在任务时间提醒'
                    : '先选择日期时间'
                "
                @click="toggleComposerReminder"
              >
                <Bell
                  :size="12"
                  :fill="composerReminderConfirmed ? 'currentColor' : 'none'"
                  aria-hidden="true"
                />
                <span>
                  {{ composerReminderConfirmed ? '已提醒' : composerCanRemind ? '确认提醒' : '先选时间' }}
                </span>
              </button>
              <PriorityMenu v-model="composerPriority" />
              <TagPicker v-model="composerTagIds" :tags="workspace.tags" variant="chip" />
              <div class="ml-auto flex items-center gap-1">
                <button
                  type="button"
                  class="grid size-7 place-items-center rounded-lg text-[var(--text-soft)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
                  aria-label="关闭添加"
                  @click="closeComposer"
                >
                  <X :size="15" aria-hidden="true" />
                </button>
                <button
                  type="submit"
                  class="grid size-8 place-items-center rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] transition-[background-color,opacity] hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-40"
                  aria-label="添加任务"
                  :disabled="workspace.taskLoading || draft.trim() === ''"
                >
                  <ArrowUp :size="16" :stroke-width="2.4" aria-hidden="true" />
                </button>
              </div>
            </div>
          </template>
        </div>
      </form>

      <p
        v-if="errorText"
        class="mx-4 mt-3 mb-0 flex items-center gap-2 rounded-lg border border-[color-mix(in_srgb,var(--danger)_25%,transparent)] bg-[var(--danger-soft)] px-3 py-2 text-[12px] text-[var(--danger)]"
        role="alert"
      >
        {{ errorText }}
      </p>

        <div class="min-h-0 flex-1 overflow-y-auto px-3 py-3">
          <div
            v-if="!workspace.booted && viewTaskCount === 0"
            class="grid h-full min-h-[220px] place-items-center"
          >
            <p class="inline-flex items-center gap-2 text-[12px] text-[var(--text-muted)]">
              <Loader2 class="animate-spin" :size="14" aria-hidden="true" />
              正在读取本地任务…
            </p>
          </div>
          <EmptyState
            v-else-if="viewTaskCount === 0"
            :icon="CircleCheck"
            :title="emptyTitle"
            :description="emptyDescription"
          />
          <template v-else>
<div v-if="activeLayout === 'list'" class="flex flex-col gap-5">
            <section v-for="group in groups" :key="group.status" class="min-w-0">
              <div class="flex items-center gap-2 px-1.5 pb-2">
                <component
                  v-if="group.icon"
                  :is="group.icon"
                  :size="16"
                  :class="group.iconClass"
                  aria-hidden="true"
                />
                <h2 class="m-0 text-[13px] font-medium tracking-[-0.01em]">{{ group.label }}</h2>
                <span
                  class="rounded-md bg-[var(--fill)] px-1.5 py-0.5 text-[11px] tabular-nums text-[var(--text-muted)]"
                >
                  {{ group.tasks.length }}
                </span>
                <div class="ml-auto flex items-center gap-1">
                  <button
                    v-if="group.status === 'overdue'"
                    type="button"
                    class="inline-flex h-6 items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:cursor-default disabled:opacity-50"
                    :disabled="reschedulingOverdue || group.tasks.length === 0"
                    :aria-label="`顺延全部 ${group.tasks.length} 条逾期任务到今天`"
                    @click="askRescheduleOverdue"
                  >
                    <CalendarClock :size="12" aria-hidden="true" />
                    {{ reschedulingOverdue ? '顺延中…' : '顺延' }}
                  </button>
                  <button
                    type="button"
                    class="grid size-6 place-items-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
                    :aria-expanded="!isGroupCollapsed(group.status)"
                    :aria-label="`${isGroupCollapsed(group.status) ? '展开' : '折叠'}${group.label}`"
                    @click="toggleGroup(group.status)"
                  >
                    <ChevronDown
                      :size="14"
                      :class="
                        cn(
                          'transition-transform duration-150',
                          isGroupCollapsed(group.status) && '-rotate-90'
                        )
                      "
                      aria-hidden="true"
                    />
                  </button>
                </div>
              </div>

              <div v-if="!isGroupCollapsed(group.status)">
                <ul
                  class="m-0 list-none divide-y divide-[var(--border)] overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--panel)] p-0"
                  :aria-label="group.label"
                >
                  <li v-for="task in group.tasks" :key="task.id">
                    <div
                      :class="
                        cn(
                          'group/row flex h-[var(--task-row)] items-center gap-2.5 px-3 transition-colors duration-100',
                          task.status === 'done' && 'opacity-70',
                          task.id === shell.selectedTaskId
                            ? 'bg-[var(--selection)]'
                            : 'hover:bg-[var(--fill)]'
                        )
                      "
                    >
                      <TaskStatusButton :task="task" @toggle="toggle(task)" />

                      <PriorityBadge :priority="task.priority" />

                      <button
                        type="button"
                        class="min-w-0 flex-1 truncate py-1 text-left text-[13px] leading-5"
                        :class="
                          cn(
                            task.status === 'done'
                              ? 'text-[var(--text-secondary)] line-through'
                              : 'text-[var(--text)]',
                            task.id === shell.selectedTaskId && 'font-medium'
                          )
                        "
                        :aria-current="task.id === shell.selectedTaskId ? 'true' : undefined"
                        @click="shell.selectTask(task.id)"
                      >
                        {{ task.title }}
                      </button>

                      <span
                        v-for="tag in workspace.tagsForTask(task.id).slice(0, 2)"
                        :key="tag.id"
                        class="hidden shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] sm:inline-flex"
                        :style="tagChipStyle(tag.color)"
                        :title="tag.name"
                      >
                        <span
                          class="size-1.5 shrink-0 rounded-full"
                          :style="{ backgroundColor: tag.color }"
                          aria-hidden="true"
                        />
                        <span class="max-w-[64px] truncate">{{ tag.name }}</span>
                      </span>
                      <span
                        v-if="workspace.tagsForTask(task.id).length > 2"
                        class="hidden shrink-0 text-[10px] text-[var(--text-muted)] sm:inline"
                      >
                        +{{ workspace.tagsForTask(task.id).length - 2 }}
                      </span>

                      <span
                        class="hidden shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10.5px] sm:inline-flex"
                        :class="
                          cn(
                            'max-w-[120px]',
                            listColorForTask(task)
                              ? 'border-transparent'
                              : 'border-[var(--border)] bg-[var(--fill)] text-[var(--text-muted)]'
                          )
                        "
                        :style="listChipStyle(task)"
                      >
                        <component :is="listIconComponent(taskListIcon(task))" :size="10" aria-hidden="true" />
                        <span class="truncate">{{ listNameFor(task) }}</span>
                      </span>

                      <span
                        :class="
                          cn(
                            'shrink-0 whitespace-nowrap text-right text-[11.5px] tabular-nums',
                            isOverdue(task)
                              ? 'text-[var(--danger)]'
                              : scheduleLabel(task)
                                ? 'text-[var(--text-secondary)]'
                                : 'text-[var(--text-soft)]'
                          )
                        "
                      >
                        {{ scheduleLabel(task) || '未安排' }}
                      </span>
                      <span
                        v-if="task.reminderAt"
                        class="-ml-1.5 inline-flex shrink-0 text-[var(--text-muted)]"
                        role="img"
                        :title="reminderLabel(task)"
                        aria-label="已设置提醒"
                      >
                        <AlarmClock :size="12" aria-hidden="true" />
                      </span>

                    </div>
                  </li>
                </ul>

                <div
                  v-if="shell.taskView !== 'next7' && shell.taskView !== 'all'"
                  class="flex items-center justify-between px-1.5 pt-2 text-[11px] text-[var(--text-muted)]"
                >
                  <span>共 {{ group.tasks.length }} 条</span>
                  <span class="inline-flex items-center gap-1">
                    <ArrowDownWideNarrow :size="12" aria-hidden="true" />
                    按日期
                  </span>
                </div>
              </div>
            </section>
          </div>
          <div
            v-else-if="activeLayout === 'table'"
            class="overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--panel)]"
          >
            <table class="w-full min-w-[560px] border-collapse text-[12px]">
              <thead
                class="bg-[var(--panel-raised)] text-[10.5px] font-medium text-[var(--text-muted)]"
              >
                <tr>
                  <th class="px-3 py-2 text-left font-medium">任务</th>
                  <th class="w-20 px-2 py-2 text-left font-medium">状态</th>
                  <th class="w-20 px-2 py-2 text-left font-medium">优先级</th>
                  <th class="w-28 px-2 py-2 text-left font-medium">清单</th>
                  <th class="w-20 px-3 py-2 text-right font-medium">日期</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="task in visibleListed"
                  :key="task.id"
                  :class="
                    cn(
                      'border-t border-[var(--border)] transition-colors',
                      task.status === 'done' && 'opacity-70',
                      task.id === shell.selectedTaskId
                        ? 'bg-[var(--selection)]'
                        : 'hover:bg-[var(--fill)]'
                    )
                  "
                >
                  <td class="px-3 py-1.5">
                    <div class="flex items-center gap-2">
                      <TaskStatusButton :task="task" @toggle="toggle(task)" />
                      <PriorityBadge :priority="task.priority" />
                      <button
                        type="button"
                        class="min-w-0 flex-1 truncate text-left text-[12.5px]"
                        :class="
                          task.status === 'done'
                            ? 'text-[var(--text-secondary)] line-through'
                            : 'text-[var(--text)]'
                        "
                        @click="shell.selectTask(task.id)"
                      >
                        {{ task.title }}
                      </button>
                      <span
                        v-for="tag in workspace.tagsForTask(task.id).slice(0, 2)"
                        :key="tag.id"
                        class="inline-flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px]"
                        :style="tagChipStyle(tag.color)"
                      >
                        {{ tag.name }}
                      </span>
                    </div>
                  </td>
                  <td class="px-2 py-1.5 text-[var(--text-secondary)]">
                    {{ statusLabel(task.status) }}
                  </td>
                  <td class="px-2 py-1.5">
                    <PriorityBadge :priority="task.priority" />
                  </td>
                  <td class="px-2 py-1.5">
                    <span
                      class="inline-flex max-w-[120px] items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10.5px]"
                      :class="
                        cn(
                          listColorForTask(task)
                            ? 'border-transparent'
                            : 'border-[var(--border)] bg-[var(--fill)] text-[var(--text-muted)]'
                        )
                      "
                      :style="listChipStyle(task)"
                    >
                      <component :is="listIconComponent(taskListIcon(task))" :size="10" aria-hidden="true" />
                      <span class="truncate">{{ listNameFor(task) }}</span>
                    </span>
                  </td>
                  <td
                    class="px-3 py-1.5 text-right whitespace-nowrap tabular-nums"
                    :class="
                      isOverdue(task)
                        ? 'text-[var(--danger)]'
                        : scheduleLabel(task)
                          ? 'text-[var(--text-secondary)]'
                          : 'text-[var(--text-soft)]'
                    "
                  >
                    {{ scheduleLabel(task) || '未安排' }}
                  
                    <span
                      v-if="task.reminderAt"
                      class="ml-1 inline-flex align-middle text-[var(--text-muted)]"
                      role="img"
                      :title="reminderLabel(task)"
                      aria-label="已设置提醒"
                    >
                      <AlarmClock :size="12" aria-hidden="true" />
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div
            v-else-if="activeLayout === 'card'"
            class="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3"
          >
            <article
              v-for="task in visibleListed"
              :key="task.id"
              :class="
                cn(
                  'flex min-h-[150px] flex-col gap-3 rounded-xl border bg-[var(--panel)] p-3.5 transition-colors',
                  task.status === 'done' && 'opacity-70',
                  task.id === shell.selectedTaskId
                    ? 'border-[var(--border-strong)] bg-[var(--selection)]'
                    : 'border-[var(--border)] hover:bg-[var(--fill)]'
                )
              "
            >
              <div class="flex items-center gap-2">
                <TaskStatusButton :task="task" @toggle="toggle(task)" />
                <PriorityBadge :priority="task.priority" />
                <span
                  class="rounded-md bg-[var(--fill)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]"
                >
                  {{ statusLabel(task.status) }}
                </span>
                <span
                  class="ml-auto size-2.5 shrink-0 rounded-full"
                  :style="{ backgroundColor: listSwatch(task) }"
                  :title="`清单：${listNameFor(task)}`"
                  aria-hidden="true"
                />
              </div>
              <button
                type="button"
                class="line-clamp-2 text-left text-[13.5px] font-medium leading-5"
                :class="
                  task.status === 'done'
                    ? 'text-[var(--text-secondary)] line-through'
                    : 'text-[var(--text)]'
                "
                @click="shell.selectTask(task.id)"
              >
                {{ task.title }}
              </button>
              <div v-if="workspace.tagsForTask(task.id).length > 0" class="flex flex-wrap gap-1">
                <span
                  v-for="tag in workspace.tagsForTask(task.id)"
                  :key="tag.id"
                  class="inline-flex max-w-[100px] items-center rounded-md border px-1.5 py-0.5 text-[10px]"
                  :style="tagChipStyle(tag.color)"
                >
                  <span class="truncate">{{ tag.name }}</span>
                </span>
              </div>
              <div class="mt-auto flex flex-wrap items-center justify-between gap-2">
                <span
                  class="inline-flex min-w-0 items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10.5px]"
                  :class="
                    cn(
                      listColorForTask(task)
                        ? 'border-transparent'
                        : 'border-[var(--border)] bg-[var(--fill)] text-[var(--text-muted)]'
                    )
                  "
                  :style="listChipStyle(task)"
                >
                  <component :is="listIconComponent(taskListIcon(task))" :size="10" aria-hidden="true" />
                  <span class="truncate">{{ listNameFor(task) }}</span>
                </span>
                <span
                  class="ml-auto shrink-0 whitespace-nowrap text-right text-[11px] tabular-nums"
                  :class="
                    isOverdue(task)
                      ? 'text-[var(--danger)]'
                      : scheduleLabel(task)
                        ? 'text-[var(--text-secondary)]'
                        : 'text-[var(--text-soft)]'
                  "
                >
                  {{ scheduleLabel(task) || '未安排' }}
                </span>
                <span
                  v-if="task.reminderAt"
                  class="-ml-1.5 inline-flex shrink-0 text-[var(--text-muted)]"
                  role="img"
                  :title="reminderLabel(task)"
                  aria-label="已设置提醒"
                >
                  <AlarmClock :size="12" aria-hidden="true" />
                </span>
              </div>
            </article>
          </div>

          <div v-else class="flex flex-col gap-4">
            <div class="flex flex-wrap items-center gap-2">
              <h2 class="m-0 text-[13px] font-medium tracking-[-0.01em]">
                {{ calendarMonthLabel }}
              </h2>
              <span
                class="rounded-md bg-[var(--fill)] px-1.5 py-0.5 text-[10.5px] tabular-nums text-[var(--text-muted)]"
              >
                {{ calendarScheduledCount }}
              </span>
              <div class="ml-auto flex items-center gap-1">
                <button
                  type="button"
                  class="grid size-7 place-items-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
                  aria-label="上个月"
                  @click="shiftCalendar(-1)"
                >
                  <ChevronLeft :size="15" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  class="rounded-md px-2 py-1 text-[11px] text-[var(--text-muted)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
                  @click="resetCalendar"
                >
                  回到本月
                </button>
                <button
                  type="button"
                  class="grid size-7 place-items-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
                  aria-label="下个月"
                  @click="shiftCalendar(1)"
                >
                  <ChevronRight :size="15" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div
              class="grid grid-cols-7 gap-px overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--border)]"
            >
              <div
                v-for="day in calendarWeekdays"
                :key="day"
                class="bg-[var(--panel-raised)] px-2 py-1.5 text-center text-[10.5px] font-medium text-[var(--text-muted)]"
              >
                {{ day }}
              </div>
              <div
                v-for="cell in calendarCells"
                :key="cell.date"
                class="min-h-[88px] bg-[var(--panel)] p-1.5"
                :class="
                  cn(
                    !cell.inMonth && 'bg-[var(--list-bg)]',
                    cell.isToday && 'bg-[var(--accent-soft)]'
                  )
                "
              >
                <div class="flex items-center justify-between">
                  <span
                    class="text-[10.5px] tabular-nums"
                    :class="
                      cn(
                        cell.inMonth
                          ? 'text-[var(--text-secondary)]'
                          : 'text-[var(--text-soft)]',
                        cell.isToday && 'font-semibold text-[var(--accent)]'
                      )
                    "
                  >
                    {{ cell.day }}
                  </span>
                  <span
                    v-if="cell.tasks.length"
                    class="text-[9.5px] tabular-nums text-[var(--text-soft)]"
                  >
                    {{ cell.tasks.length }}
                  </span>
                </div>
                <div class="mt-1 flex flex-col gap-0.5">
                  <button
                    v-for="task in cell.tasks.slice(0, 3)"
                    :key="task.id"
                    type="button"
                    class="flex min-w-0 items-center gap-1 rounded px-1 py-0.5 text-left text-[10.5px] transition-colors hover:bg-[var(--fill)]"
                    :class="
                      task.status === 'done'
                        ? 'text-[var(--text-soft)] line-through opacity-80'
                        : 'text-[var(--text-secondary)]'
                    "
                    @click="shell.selectTask(task.id)"
                  >
                    <span
                      :class="cn('size-1.5 shrink-0 rounded-full', statusDotClass(task.status))"
                      aria-hidden="true"
                    />
                    <span class="truncate">{{ task.title }}</span>
                  </button>
                  <span
                    v-if="cell.tasks.length > 3"
                    class="px-1 text-[9.5px] text-[var(--text-soft)]"
                  >
                    +{{ cell.tasks.length - 3 }}
                  </span>
                </div>
              </div>
            </div>

            <p
              v-if="!calendarHasTasks && unscheduledTasks.length === 0"
              class="m-0 text-[11px] text-[var(--text-muted)]"
            >
              这个月没有到期任务，可以切换月份。
            </p>

            <section v-if="unscheduledTasks.length" class="flex flex-col gap-2">
              <div class="flex items-center gap-2">
                <CalendarDays :size="14" class="text-[var(--text-muted)]" aria-hidden="true" />
                <h2 class="m-0 text-[12px] font-medium">未安排</h2>
                <span
                  class="rounded-md bg-[var(--fill)] px-1.5 py-0.5 text-[10.5px] tabular-nums text-[var(--text-muted)]"
                >
                  {{ unscheduledTasks.length }}
                </span>
              </div>
              <div
                class="divide-y divide-[var(--border)] overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--panel)]"
              >
                <button
                  v-for="task in unscheduledTasks"
                  :key="task.id"
                  type="button"
                  class="flex w-full items-center gap-2 px-3 py-2 text-left transition-colors hover:bg-[var(--fill)]"
                  :class="cn(task.status === 'done' && 'opacity-70')"
                  @click="shell.selectTask(task.id)"
                >
                  <span
                    :class="cn('size-2 shrink-0 rounded-full', statusDotClass(task.status))"
                    aria-hidden="true"
                  />
                  <span
                    class="min-w-0 flex-1 truncate text-[12px]"
                    :class="
                      task.status === 'done'
                        ? 'text-[var(--text-secondary)] line-through'
                        : 'text-[var(--text)]'
                    "
                  >
                    {{ task.title }}
                  </span>
                  <span class="shrink-0 text-[10.5px] text-[var(--text-muted)]">
                    {{ listNameFor(task) }}
                  </span>
                </button>
              </div>
            </section>
          </div>
          </template>
        </div>
      </div>

      <div
        v-if="selected && !narrow"
        class="group relative w-1 shrink-0 cursor-col-resize"
        role="separator"
        aria-orientation="vertical"
        aria-label="调整任务详情宽度"
        @pointerdown="startDetailResize"
      >
        <span
          class="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-[var(--border)] transition-colors group-hover:bg-[var(--accent)]"
          aria-hidden="true"
        />
      </div>

      <TaskDetail
          v-if="selected"
          :task="selected"
          :lists="workspace.lists"
          :tags="workspace.tags"
          :tag-ids="selectedTagIds"
          :steps="workspace.steps"
          :step-loading="workspace.stepLoading"
          :step-error="stepErrorText"
          :width="detailWidth"
          :error="errorText"
          :narrow="narrow"
          @update="queueTaskUpdate"
          @add-step="addStep"
          @toggle-step="toggleStep"
          @update-step="updateStep"
          @delete-step="deleteStep"
          @delete="askDeleteTask"
          @set-tags="updateTaskTags"
          @close="closeDetail"
        />
    </div>

    <ConfirmDialog
      :open="rescheduleConfirmOpen"
      title="顺延逾期任务"
      message="将当前所有已逾期的任务顺延到今天，确定要顺延吗？"
      confirm-label="顺延"
      @confirm="rescheduleOverdue"
      @cancel="rescheduleConfirmOpen = false"
    />
    <ConfirmDialog
      :open="deleteTarget !== null"
      title="删除任务"
      :message="`确定要删除「${deleteTarget?.title ?? ''}」吗？删除后无法恢复。`"
      :confirm-label="deletingTask ? '删除中…' : '删除'"
      @confirm="confirmDeleteTask"
      @cancel="cancelDeleteTask"
    />
  </section>
</template>