import { ref, type Ref } from 'vue'
import type { DesktopBridge, Habit, HabitGoalType, HabitLog, HabitPatch } from './api'

const HISTORY_FROM = '2000-01-01'

export function localDate(now: Date = new Date()): string {
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/** Calendar date (YYYY-MM-DD) for `timeZone`; falls back to the local zone. */
export function dateInTimeZone(timeZone: string, now: Date = new Date()): string {
  try {
    const formatted = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(now)
    return formatted.replaceAll('/', '-')
  } catch {
    return localDate(now)
  }
}

/** Wall-clock time (HH:MM) for `timeZone`; falls back to the local zone. */
export function timeInTimeZone(timeZone: string, now: Date = new Date()): string {
  try {
    const formatted = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).format(now)
    return formatted
  } catch {
    return localTimeFallback(now)
  }
}

function localTimeFallback(now: Date): string {
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
}

export function addDays(date: string, delta: number): string {
  const [year, month, day] = date.split('-').map((part) => Number.parseInt(part, 10))
  const utc = new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, (day ?? 1) + delta))
  return utc.toISOString().slice(0, 10)
}

export function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [year, month, day] = value.split('-').map((part) => Number(part))
  if (!year || !month || !day) return false
  if (month < 1 || month > 12 || day < 1 || day > 31) return false
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.toISOString().slice(0, 10) === value
}

export function isValidTime(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
}

/** ISO weekday number: 1 = Monday … 7 = Sunday. */
export function isoWeekday(date: string): number {
  const [year, month, day] = date.split('-').map((part) => Number(part))
  if (!year || !month || !day) return 0
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay()
  return weekday === 0 ? 7 : weekday
}

const DEFAULT_WEEKDAYS = [1, 2, 3, 4, 5, 6, 7]
const WEEKDAY_SCHEDULE = [1, 2, 3, 4, 5]

/** Whether `habit` is expected to be checked on `date` (ignores pause state). */
export function habitScheduledOn(habit: Habit, date: string): boolean {
  if (!isValidDate(date)) return false
  if (habit.startDate && date < habit.startDate) return false
  if (habit.durationDays !== null && habit.durationDays !== undefined) {
    const start = habit.startDate || date
    const end = addDays(start, habit.durationDays - 1)
    if (date > end) return false
  }
  if (habit.scheduleType === 'daily') return true
  const days =
    habit.weekdays && habit.weekdays.length > 0
      ? habit.weekdays
      : habit.scheduleType === 'weekdays'
        ? WEEKDAY_SCHEDULE
        : DEFAULT_WEEKDAYS
  return days.includes(isoWeekday(date))
}

/** The last date of the habit's schedule window, or null when it runs forever. */
export function habitEndDate(habit: Habit): string | null {
  if (habit.durationDays === null || habit.durationDays === undefined) return null
  if (!habit.startDate || !isValidDate(habit.startDate)) return null
  return addDays(habit.startDate, habit.durationDays - 1)
}

export function isLogDone(
  habit: Pick<Habit, 'targetQuantity'>,
  log: HabitLog | undefined | null
): boolean {
  return Boolean(log && log.status === 'done' && log.quantity >= Math.max(1, habit.targetQuantity))
}

/** Completed amount for a log: quantity for quantity goals, 1 for once-daily goals. */
export function logQuantity(habit: Pick<Habit, 'goalType'>, log: HabitLog): number {
  if (log.status !== 'done') return 0
  return habit.goalType === 'quantity' ? log.quantity : Math.min(1, log.quantity)
}

/** Progress on a quantity goal for one day (0..target). */
export function logProgress(habit: Habit, log: HabitLog | undefined | null): number {
  if (!log || log.status !== 'done') return 0
  return Math.min(Math.max(0, log.quantity), Math.max(1, habit.targetQuantity))
}

export function currentStreak(logs: HabitLog[], targetQuantity: number, today: string): number {
  const qualifying = new Set(
    logs
      .filter((log) => log.status === 'done' && log.quantity >= targetQuantity && log.logDate <= today)
      .map((log) => log.logDate)
  )
  let streak = 0
  let cursor = today
  while (qualifying.has(cursor)) {
    streak += 1
    cursor = addDays(cursor, -1)
  }
  return streak
}

function previousScheduledDay(habit: Habit, from: string): string | null {
  let cursor = addDays(from, -1)
  for (let step = 0; step < 31; step += 1) {
    if (habit.startDate && cursor < habit.startDate) return null
    if (habitScheduledOn(habit, cursor)) return cursor
    cursor = addDays(cursor, -1)
  }
  return null
}

/**
 * Consecutive scheduled days (ending today, or the most recent scheduled day when today is
 * not scheduled) where the habit reached its target.
 */
export function habitStreak(habit: Habit, logs: readonly HabitLog[], today: string): number {
  const qualifying = new Set(
    logs
      .filter((log) => isLogDone(habit, log) && log.logDate <= today)
      .map((log) => log.logDate)
  )
  if (habitEndDate(habit) !== null && habit.startDate > today) return 0
  let cursor: string | null = today
  for (let step = 0; step < 31 && cursor !== null; step += 1) {
    if (habitScheduledOn(habit, cursor)) break
    cursor = previousScheduledDay(habit, cursor)
  }
  if (cursor === null || !habitScheduledOn(habit, cursor)) return 0
  let streak = 0
  while (cursor !== null && qualifying.has(cursor)) {
    streak += 1
    cursor = previousScheduledDay(habit, cursor)
    if (streak > 3660) break
  }
  return streak
}

export interface HabitStats {
  monthDoneDays: number
  totalDoneDays: number
  monthCompletionRate: number
  currentStreak: number
  monthQuantity: number
  totalQuantity: number
}

/** Aggregates the six stat cards for `habit` at `today` (YYYY-MM-DD). */
export function habitStats(habit: Habit, logs: readonly HabitLog[], today: string): HabitStats {
  const month = today.slice(0, 7)
  const qualifying = logs.filter(
    (log) =>
      isLogDone(habit, log) &&
      log.logDate <= today &&
      (!habit.startDate || log.logDate >= habit.startDate)
  )
  const doneDates = new Set(qualifying.map((log) => log.logDate))
  const monthLogs = qualifying.filter((log) => log.logDate.startsWith(month))
  const monthQuantity = monthLogs.reduce((sum, log) => sum + logQuantity(habit, log), 0)
  const totalQuantity = qualifying.reduce((sum, log) => sum + logQuantity(habit, log), 0)

  let scheduledDays = 0
  let completedScheduled = 0
  const [year, monthNumber] = month.split('-').map((part) => Number(part))
  if (year && monthNumber) {
    const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()
    for (let day = 1; day <= daysInMonth; day += 1) {
      const date = `${month}-${String(day).padStart(2, '0')}`
      if (date > today) break
      if (!habitScheduledOn(habit, date)) continue
      scheduledDays += 1
      if (doneDates.has(date)) completedScheduled += 1
    }
  }
  const monthCompletionRate =
    scheduledDays === 0 ? 0 : Math.round((completedScheduled / scheduledDays) * 100)

  return {
    monthDoneDays: monthLogs.length,
    totalDoneDays: qualifying.length,
    monthCompletionRate,
    currentStreak: habitStreak(habit, logs, today),
    monthQuantity,
    totalQuantity
  }
}

export type HabitDayState = 'done' | 'partial' | 'none' | 'empty' | 'future'

/** Per-habit state for one calendar cell. */
export function habitDayState(
  habit: Habit,
  logs: readonly HabitLog[],
  date: string,
  today: string
): HabitDayState {
  if (!habitScheduledOn(habit, date)) return 'empty'
  if (date > today) return 'future'
  const log = logs.find((entry) => entry.logDate === date)
  if (isLogDone(habit, log)) return 'done'
  if (habit.goalType === 'quantity' && log && log.status === 'done' && log.quantity > 0) {
    return 'partial'
  }
  return 'none'
}

export type DayCompletion = 'complete' | 'partial' | 'none' | 'empty'

export interface DaySummary {
  scheduled: number
  completed: number
  status: DayCompletion
}

/** Aggregated completion across active habits for the week strip. */
export function daySummary(
  habits: readonly Habit[],
  logs: Readonly<Record<string, HabitLog[]>>,
  date: string
): DaySummary {
  let scheduled = 0
  let completed = 0
  for (const habit of habits) {
    if (habit.pausedAt !== null) continue
    if (!habitScheduledOn(habit, date)) continue
    scheduled += 1
    if (isLogDone(habit, logs[habit.id]?.find((log) => log.logDate === date) ?? null)) {
      completed += 1
    }
  }
  const status: DayCompletion =
    scheduled === 0 ? 'empty' : completed === 0 ? 'none' : completed === scheduled ? 'complete' : 'partial'
  return { scheduled, completed, status }
}

export type HabitDraftSchedule = 'daily' | 'weekly'

export interface HabitDraft {
  title: string
  icon: string
  scheduleType: HabitDraftSchedule
  /** ISO weekdays 1..7 (Monday..Sunday), only used when scheduleType is weekly. */
  weekdays: number[]
  goalType: HabitGoalType
  targetQuantity: number
  startDate: string
  durationDays: number | null
  reminderTime: string | null
  autoLog: boolean
}

export function draftFromHabit(habit: Habit): HabitDraft {
  const weekly = habit.scheduleType !== 'daily'
  return {
    title: habit.title,
    icon: habit.icon,
    scheduleType: weekly ? 'weekly' : 'daily',
    weekdays:
      weekly && habit.weekdays && habit.weekdays.length > 0 ? [...habit.weekdays] : [1, 2, 3, 4, 5],
    goalType: habit.goalType,
    targetQuantity: habit.targetQuantity,
    startDate: habit.startDate || localDate(),
    durationDays: habit.durationDays,
    reminderTime: habit.reminderTime,
    autoLog: habit.autoLog
  }
}

export function emptyDraft(startDate: string = localDate()): HabitDraft {
  return {
    title: '',
    icon: '😊',
    scheduleType: 'daily',
    weekdays: [1, 2, 3, 4, 5],
    goalType: 'once',
    targetQuantity: 1,
    startDate,
    durationDays: null,
    reminderTime: null,
    autoLog: true
  }
}

function normalizeDraft(
  draft: HabitDraft
): { scheduleType: 'daily' | 'weekly'; weekdays: number[]; targetQuantity: number; title: string; icon: string; startDate: string; durationDays: number | null; reminderTime: string | null } | null {
  const title = draft.title.trim()
  if (title.length === 0 || title.length > 200) return null
  const icon = draft.icon.trim()
  if (icon.length === 0 || Array.from(icon).length > 16) return null
  if (draft.scheduleType !== 'daily' && draft.scheduleType !== 'weekly') return null
  let weekdays: number[] = []
  if (draft.scheduleType === 'weekly') {
    weekdays = [...new Set(draft.weekdays)].filter((day) => Number.isInteger(day) && day >= 1 && day <= 7).sort((a, b) => a - b)
    if (weekdays.length === 0) return null
  }
  if (draft.goalType !== 'once' && draft.goalType !== 'quantity') return null
  const targetQuantity =
    draft.goalType === 'once' ? 1 : Math.round(draft.targetQuantity)
  if (!Number.isInteger(targetQuantity) || targetQuantity < 1 || targetQuantity > 1000) return null
  if (!isValidDate(draft.startDate)) return null
  let durationDays: number | null = null
  if (draft.durationDays !== null && draft.durationDays !== undefined) {
    durationDays = Math.round(draft.durationDays)
    if (!Number.isInteger(durationDays) || durationDays < 1 || durationDays > 3650) return null
  }
  let reminderTime: string | null = null
  if (draft.reminderTime !== null && draft.reminderTime !== undefined && draft.reminderTime !== '') {
    if (!isValidTime(draft.reminderTime)) return null
    reminderTime = draft.reminderTime
  }
  return {
    title,
    icon,
    scheduleType: draft.scheduleType,
    weekdays,
    targetQuantity,
    startDate: draft.startDate,
    durationDays,
    reminderTime
  }
}

export interface HabitCheckInResult {
  habitId: string
  date: string
  log: HabitLog
  /** True when the day's target is now reached. */
  completed: boolean
  /** True when this action moved the day from incomplete to complete. */
  justCompleted: boolean
}

export interface HabitStoreOptions {
  timeZone: () => string
  now?: () => Date
  newId?: () => string
}

export interface HabitStore {
  habits: Ref<Habit[]>
  todayLogs: Ref<Record<string, HabitLog>>
  logs: Ref<Record<string, HabitLog[]>>
  streaks: Ref<Record<string, number>>
  loading: Ref<boolean>
  saving: Ref<boolean>
  error: Ref<string | null>
  refresh: () => Promise<void>
  create: (draft: HabitDraft) => Promise<Habit | null>
  updateHabit: (habitId: string, draft: HabitDraft) => Promise<boolean>
  updatePatch: (habitId: string, patch: HabitPatch) => Promise<boolean>
  togglePause: (habitId: string) => Promise<boolean>
  checkIn: (habitId: string, date?: string) => Promise<HabitCheckInResult | null>
  completeToday: (habitId: string) => Promise<HabitCheckInResult | null>
  saveJournal: (habitId: string, logDate: string, note: string, mood: number | null) => Promise<boolean>
  remove: (habitId: string) => Promise<boolean>
}

export function createHabitStore(bridge: DesktopBridge, options: HabitStoreOptions): HabitStore {
  const habits = ref<Habit[]>([])
  const todayLogs = ref<Record<string, HabitLog>>({})
  const logs = ref<Record<string, HabitLog[]>>({})
  const streaks = ref<Record<string, number>>({})
  const loading = ref(false)
  const saving = ref(false)
  const error = ref<string | null>(null)
  const newId = options.newId ?? (() => crypto.randomUUID())
  const now = options.now ?? (() => new Date())

  function sortedRows(rows: readonly HabitLog[]): HabitLog[] {
    return [...rows].sort((left, right) => left.logDate.localeCompare(right.logDate))
  }

  function applyLogs(habitId: string, rows: HabitLog[]): void {
    const sorted = sortedRows(rows)
    logs.value = { ...logs.value, [habitId]: sorted }
    const habit = habits.value.find((candidate) => candidate.id === habitId)
    if (!habit) return
    const today = dateInTimeZone(habit.timeZone, now())
    const todayLog = sorted.find((log) => log.logDate === today)
    const nextTodayLogs = { ...todayLogs.value }
    if (todayLog) nextTodayLogs[habitId] = todayLog
    else delete nextTodayLogs[habitId]
    todayLogs.value = nextTodayLogs
    streaks.value = { ...streaks.value, [habitId]: habitStreak(habit, sorted, today) }
  }

  function replaceHabit(updated: Habit): void {
    habits.value = habits.value.map((candidate) =>
      candidate.id === updated.id ? updated : candidate
    )
  }

  async function refresh(): Promise<void> {
    loading.value = true
    error.value = null
    try {
      habits.value = await bridge.listHabits()
      const nextLogs: Record<string, HabitLog[]> = {}
      const nextTodayLogs: Record<string, HabitLog> = {}
      const nextStreaks: Record<string, number> = {}
      for (const habit of habits.value) {
        const day = dateInTimeZone(habit.timeZone, now())
        const rows = sortedRows(await bridge.listHabitLogs(habit.id, HISTORY_FROM, day))
        nextLogs[habit.id] = rows
        const todayLog = rows.find((log) => log.logDate === day)
        if (todayLog) nextTodayLogs[habit.id] = todayLog
        nextStreaks[habit.id] = habitStreak(habit, rows, day)
      }
      logs.value = nextLogs
      todayLogs.value = nextTodayLogs
      streaks.value = nextStreaks
    } catch {
      error.value = 'HABITS_LOAD_FAILED'
    } finally {
      loading.value = false
    }
  }

  async function create(draft: HabitDraft): Promise<Habit | null> {
    const normalized = normalizeDraft(draft)
    if (!normalized) {
      error.value = 'INVALID_HABIT'
      return null
    }
    saving.value = true
    error.value = null
    try {
      const habit = await bridge.createHabit({
        id: newId(),
        title: normalized.title,
        scheduleType: normalized.scheduleType,
        weekdays: normalized.scheduleType === 'weekly' ? normalized.weekdays : undefined,
        targetQuantity: normalized.targetQuantity,
        unit: 'count',
        timeZone: options.timeZone(),
        icon: normalized.icon,
        goalType: draft.goalType,
        startDate: normalized.startDate,
        durationDays: normalized.durationDays,
        reminderTime: normalized.reminderTime,
        autoLog: draft.autoLog
      })
      habits.value = [habit, ...habits.value.filter((existing) => existing.id !== habit.id)]
      logs.value = { ...logs.value, [habit.id]: [] }
      streaks.value = { ...streaks.value, [habit.id]: 0 }
      return habit
    } catch {
      error.value = 'HABIT_CREATE_FAILED'
      return null
    } finally {
      saving.value = false
    }
  }

  async function updateHabit(habitId: string, draft: HabitDraft): Promise<boolean> {
    const existing = habits.value.find((candidate) => candidate.id === habitId)
    if (!existing) {
      error.value = 'HABIT_NOT_FOUND'
      return false
    }
    const normalized = normalizeDraft(draft)
    if (!normalized) {
      error.value = 'INVALID_HABIT'
      return false
    }
    saving.value = true
    error.value = null
    try {
      const updated = await bridge.updateHabit(habitId, {
        title: normalized.title,
        scheduleType: normalized.scheduleType,
        weekdays: normalized.scheduleType === 'weekly' ? normalized.weekdays : null,
        targetQuantity: normalized.targetQuantity,
        icon: normalized.icon,
        goalType: draft.goalType,
        startDate: normalized.startDate,
        durationDays: normalized.durationDays,
        reminderTime: normalized.reminderTime,
        autoLog: draft.autoLog
      })
      replaceHabit(updated)
      applyLogs(habitId, logs.value[habitId] ?? [])
      return true
    } catch {
      error.value = 'HABIT_UPDATE_FAILED'
      return false
    } finally {
      saving.value = false
    }
  }

  async function updatePatch(habitId: string, patch: HabitPatch): Promise<boolean> {
    const existing = habits.value.find((candidate) => candidate.id === habitId)
    if (!existing) {
      error.value = 'HABIT_NOT_FOUND'
      return false
    }
    saving.value = true
    error.value = null
    try {
      const updated = await bridge.updateHabit(habitId, patch)
      replaceHabit(updated)
      applyLogs(habitId, logs.value[habitId] ?? [])
      return true
    } catch {
      error.value = 'HABIT_UPDATE_FAILED'
      return false
    } finally {
      saving.value = false
    }
  }

  async function togglePause(habitId: string): Promise<boolean> {
    const habit = habits.value.find((candidate) => candidate.id === habitId)
    if (!habit) {
      error.value = 'HABIT_NOT_FOUND'
      return false
    }
    return updatePatch(habitId, { paused: habit.pausedAt === null })
  }

  async function checkIn(habitId: string, date?: string): Promise<HabitCheckInResult | null> {
    const habit = habits.value.find((candidate) => candidate.id === habitId)
    if (!habit) {
      error.value = 'HABIT_NOT_FOUND'
      return null
    }
    const day = date ?? dateInTimeZone(habit.timeZone, now())
    if (!isValidDate(day)) {
      error.value = 'INVALID_HABIT_LOG'
      return null
    }
    const target = Math.max(1, habit.targetQuantity)
    const rows = logs.value[habitId] ?? []
    const current = rows.find((entry) => entry.logDate === day) ?? null
    const wasDone = isLogDone(habit, current)
    let quantity = 0
    let status: 'done' | 'skipped' = 'skipped'
    if (!wasDone) {
      if (habit.goalType === 'quantity') {
        const previous = current && current.status === 'done' ? current.quantity : 0
        quantity = Math.min(target, previous + 1)
        status = 'done'
      } else {
        quantity = target
        status = 'done'
      }
    }
    saving.value = true
    error.value = null
    try {
      const log = await bridge.upsertHabitLog({
        habitId,
        logDate: day,
        quantity,
        status
      })
      const nextRows = [...rows.filter((entry) => entry.logDate !== day), log]
      applyLogs(habitId, nextRows)
      const completed = isLogDone(habit, log)
      return {
        habitId,
        date: day,
        log,
        completed,
        justCompleted: completed && !wasDone
      }
    } catch {
      error.value = 'CHECK_IN_FAILED'
      return null
    } finally {
      saving.value = false
    }
  }

  /** Marks today's target fully complete in one step (used by reminder popup actions). */
  async function completeToday(habitId: string): Promise<HabitCheckInResult | null> {
    const habit = habits.value.find((candidate) => candidate.id === habitId)
    if (!habit) {
      error.value = 'HABIT_NOT_FOUND'
      return null
    }
    const day = dateInTimeZone(habit.timeZone, now())
    if (!isValidDate(day)) {
      error.value = 'INVALID_HABIT_LOG'
      return null
    }
    const target = Math.max(1, habit.targetQuantity)
    const rows = logs.value[habitId] ?? []
    const current = rows.find((entry) => entry.logDate === day) ?? null
    if (isLogDone(habit, current) && current) {
      return {
        habitId,
        date: day,
        log: current,
        completed: true,
        justCompleted: false
      }
    }
    saving.value = true
    error.value = null
    try {
      const log = await bridge.upsertHabitLog({
        habitId,
        logDate: day,
        quantity: target,
        status: 'done'
      })
      const nextRows = [...rows.filter((entry) => entry.logDate !== day), log]
      applyLogs(habitId, nextRows)
      return {
        habitId,
        date: day,
        log,
        completed: isLogDone(habit, log),
        justCompleted: true
      }
    } catch {
      error.value = 'CHECK_IN_FAILED'
      return null
    } finally {
      saving.value = false
    }
  }

  async function saveJournal(
    habitId: string,
    logDate: string,
    note: string,
    mood: number | null
  ): Promise<boolean> {
    const trimmed = note.trim()
    if (Array.from(trimmed).length > 2000) {
      error.value = 'INVALID_HABIT_LOG'
      return false
    }
    if (mood !== null && (!Number.isInteger(mood) || mood < 1 || mood > 5)) {
      error.value = 'INVALID_HABIT_LOG'
      return false
    }
    saving.value = true
    error.value = null
    try {
      const updated = await bridge.updateHabitLogJournal({
        habitId,
        logDate,
        note: trimmed,
        mood
      })
      const rows = (logs.value[habitId] ?? []).filter((entry) => entry.logDate !== logDate)
      applyLogs(habitId, [...rows, updated])
      return true
    } catch {
      error.value = 'HABIT_JOURNAL_FAILED'
      return false
    } finally {
      saving.value = false
    }
  }

  async function remove(habitId: string): Promise<boolean> {
    const habit = habits.value.find((candidate) => candidate.id === habitId)
    if (!habit) {
      error.value = 'HABIT_NOT_FOUND'
      return false
    }
    saving.value = true
    error.value = null
    try {
      await bridge.deleteHabit(habitId, habit.version)
      habits.value = habits.value.filter((candidate) => candidate.id !== habitId)
      const nextLogs = { ...logs.value }
      delete nextLogs[habitId]
      logs.value = nextLogs
      const nextToday = { ...todayLogs.value }
      delete nextToday[habitId]
      todayLogs.value = nextToday
      const nextStreaks = { ...streaks.value }
      delete nextStreaks[habitId]
      streaks.value = nextStreaks
      return true
    } catch {
      error.value = 'HABIT_DELETE_FAILED'
      return false
    } finally {
      saving.value = false
    }
  }

  return {
    habits,
    todayLogs,
    logs,
    streaks,
    loading,
    saving,
    error,
    refresh,
    create,
    updateHabit,
    updatePatch,
    togglePause,
    checkIn,
    completeToday,
    saveJournal,
    remove
  }
}