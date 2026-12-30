import type { Task } from './api'

/** Local inbox created by the desktop shell. Other lists are user lists. */
export const INBOX_LIST_ID = 'list-inbox'

/**
 * Priority is 0–3, matching the server. 2 and 3 are the high-priority smart view.
 * The product spec does not name the four levels; the desktop treats 2 as high and 3 as urgent.
 */
export const HIGH_PRIORITY_MIN = 3

export type StatusFilter = 'open' | 'todo' | 'in_progress' | 'done' | 'all'

export type TaskBoardView =
  | 'inbox'
  | 'today'
  | 'next7'
  | 'all'
  | 'list'
  | 'high'
  | 'unscheduled'

export interface TaskViewQuery {
  view: TaskBoardView
  listId?: string | null
  /** IANA zone used to decide which calendar day an absolute due instant falls on. */
  timeZone: string
  now: Date
  query: string
  status: StatusFilter
}

export function localDateInZone(instant: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(instant)
  const year = parts.find((part) => part.type === 'year')?.value
  const month = parts.find((part) => part.type === 'month')?.value
  const day = parts.find((part) => part.type === 'day')?.value
  if (!year || !month || !day) return ''
  return `${year}-${month}-${day}`
}

export function addCalendarDays(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split('-').map((part) => Number(part))
  if (!year || !month || !day) return isoDate
  const utc = new Date(Date.UTC(year, month - 1, day))
  utc.setUTCDate(utc.getUTCDate() + days)
  return utc.toISOString().slice(0, 10)
}

/**
 * All-day tasks compare `dueLocalDate` as a calendar date.
 * Timed tasks convert `dueAt` into the viewer's time zone.
 */
export function taskDueDate(task: Task, timeZone: string): string | null {
  if (task.allDay || (task.dueLocalDate && !task.dueAt)) return task.dueLocalDate
  return localDateFromInstant(task.dueAt, timeZone)
}

function localDateFromInstant(value: string | null, timeZone: string): string | null {
  if (!value) return null
  const instant = new Date(value)
  if (Number.isNaN(instant.getTime())) return null
  const date = localDateInZone(instant, timeZone)
  return date === '' ? null : date
}

/**
 * Overdue is decided only by the calendar date, never by the time of day or reminder time.
 * A timed task due today is not overdue until tomorrow; a time range is overdue once its end
 * date has passed. All-day tasks use their local date directly.
 */
export function isTaskOverdue(task: Task, timeZone: string, now: Date = new Date()): boolean {
  if (task.status === 'done' || task.status === 'archived') return false
  const due = taskDueDate(task, timeZone)
  return due !== null && due < localDateInZone(now, timeZone)
}

function taskRangeDates(
  task: Task,
  timeZone: string
): { start: string; end: string } | null {
  if (!task.startAt || !task.dueAt) return null
  const start = localDateFromInstant(task.startAt, timeZone)
  const end = localDateFromInstant(task.dueAt, timeZone)
  return start !== null && end !== null ? { start, end } : null
}

/** A time range is visible in a date window while any part of it overlaps the window. */
function rangeOverlaps(task: Task, from: string, to: string, timeZone: string): boolean {
  const range = taskRangeDates(task, timeZone)
  return range !== null && range.start <= to && range.end >= from
}

export interface TaskDateSpan {
  start: string
  end: string
}

/** Inclusive local-date span used by the calendar. Single-date tasks return the same start and end. */
export function taskDateSpan(task: Task, timeZone: string): TaskDateSpan | null {
  const range = taskRangeDates(task, timeZone)
  if (range !== null) return range
  const date = taskTodoDate(task, timeZone)
  return date === null ? null : { start: date, end: date }
}

const WEEKDAY_LABELS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']

/** Monday-based weekday index: 0 = Monday, 6 = Sunday. */
function weekdayIndex(isoDate: string): number {
  const [year, month, day] = isoDate.split('-').map((part) => Number(part))
  if (!year || !month || !day) return 0
  return (new Date(Date.UTC(year, month - 1, day)).getUTCDay() + 6) % 7
}

/**
 * Formats a calendar date for the to-do list.
 * Prefers 今天/昨天/明天/后天, then the weekday inside the current Monday–Sunday week,
 * then M月D日, and finally YYYY年M月D日 outside the current year.
 */
export function formatTaskDate(isoDate: string, today: string): string {
  if (isoDate === '') return ''
  if (isoDate === today) return '今天'
  if (isoDate === addCalendarDays(today, -1)) return '昨天'
  if (isoDate === addCalendarDays(today, 1)) return '明天'
  if (isoDate === addCalendarDays(today, 2)) return '后天'
  const weekStart = addCalendarDays(today, -weekdayIndex(today))
  const weekEnd = addCalendarDays(weekStart, 6)
  if (isoDate >= weekStart && isoDate <= weekEnd) {
    return WEEKDAY_LABELS[weekdayIndex(isoDate)] ?? isoDate
  }
  const [year, month, day] = isoDate.split('-').map((part) => Number(part))
  if (!year || !month || !day) return isoDate
  return year === Number(today.slice(0, 4))
    ? `${month}月${day}日`
    : `${year}年${month}月${day}日`
}

/** Local clock label for a timed task or reminder, e.g. 9时05分. */
export function formatTaskClock(value: string | null): string {
  if (!value) return ''
  const instant = new Date(value)
  if (Number.isNaN(instant.getTime())) return ''
  return instant.getHours() + '时' + String(instant.getMinutes()).padStart(2, '0') + '分'
}

/** Date or date-range label shown in the to-do list. Ranges keep both endpoints. */
export function taskScheduleLabel(task: Task, timeZone: string, now: Date = new Date()): string {
  const today = localDateInZone(now, timeZone)
  const range = taskRangeDates(task, timeZone)
  if (range !== null) {
    const start = formatTaskDate(range.start, today)
    const end = formatTaskDate(range.end, today)
    return start === end ? start : `${start}–${end}`
  }
  const date = taskTodoDate(task, timeZone)
  return date === null ? '' : formatTaskDate(date, today)
}

/**
 * Calendar date the to-do list uses for labels, grouping, sorting and counts.
 * A task with a time range belongs to its start date: a range from tomorrow to
 * the day after tomorrow is listed under tomorrow. Without a start it falls
 * back to the due date. This is a display date only; Today and Next 7 Days
 * still include a range while any part of it overlaps the view window.
 */
export function taskTodoDate(task: Task, timeZone: string): string | null {
  if (!task.allDay && !task.dueLocalDate) {
    const start = localDateFromInstant(task.startAt, timeZone)
    if (start !== null) return start
  }
  return taskDueDate(task, timeZone)
}

function passesStatus(task: Task, status: StatusFilter): boolean {
  if (status === 'all') return true
  if (status === 'open') return task.status === 'todo' || task.status === 'in_progress'
  return task.status === status
}

function inView(task: Task, query: TaskViewQuery, today: string): boolean {
  const date = taskTodoDate(task, query.timeZone)
  switch (query.view) {
    case 'inbox':
      return task.listId === INBOX_LIST_ID
    case 'today':
      return date === today || rangeOverlaps(task, today, today, query.timeZone)
    case 'next7': {
      const weekEnd = addCalendarDays(today, 6)
      return (
        (date !== null && date >= today && date <= weekEnd) ||
        rangeOverlaps(task, today, weekEnd, query.timeZone)
      )
    }
    case 'all':
      return true
    case 'list':
      return query.listId != null && task.listId === query.listId
    case 'high':
      return task.priority >= HIGH_PRIORITY_MIN
    case 'unscheduled':
      return date === null
    default:
      return false
  }
}

export function filterTasks(tasks: readonly Task[], query: TaskViewQuery): Task[] {
  const today = localDateInZone(query.now, query.timeZone)
  const needle = query.query.trim().toLocaleLowerCase()
  return tasks
    .filter((task) => inView(task, query, today))
    .filter((task) => passesStatus(task, query.status))
    .filter((task) => needle === '' || task.title.toLocaleLowerCase().includes(needle))
    .slice()
    .sort((left, right) => {
      const leftDate = taskTodoDate(left, query.timeZone) ?? '9999-99-99'
      const rightDate = taskTodoDate(right, query.timeZone) ?? '9999-99-99'
      if (leftDate !== rightDate) return leftDate < rightDate ? -1 : 1
      return left.title.localeCompare(right.title, 'zh')
    })
}

export function viewTitle(view: TaskBoardView, listName?: string): string {
  switch (view) {
    case 'inbox':
      return '收集箱'
    case 'today':
      return '今天'
    case 'next7':
      return '最近 7 天'
    case 'all':
      return '全部任务'
    case 'list':
      return listName && listName !== '' ? listName : '清单'
    case 'high':
      return '高优先级'
    case 'unscheduled':
      return '未安排'
    default:
      return '任务'
  }
}
