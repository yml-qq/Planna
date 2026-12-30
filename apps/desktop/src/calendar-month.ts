import type { Task } from './api'
import { taskDateSpan } from './task-views'

/** Sunday-first labels, matching the month grid reference. */
export const CALENDAR_WEEKDAY_LABELS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const
export const CALENDAR_WEEK_COUNT = 6
export const CALENDAR_DAY_COUNT = CALENDAR_WEEK_COUNT * 7

export interface CalendarDay {
  date: string
  day: number
  inMonth: boolean
  isToday: boolean
  /** 0 = Sunday, 6 = Saturday. */
  weekday: number
}

export interface CalendarBar {
  key: string
  task: Task
  week: number
  startCol: number
  endCol: number
  lane: number
  continuesBefore: boolean
  continuesAfter: boolean
}

export interface CalendarWeek {
  days: CalendarDay[]
  bars: CalendarBar[]
  /** Number of tasks hidden below the lane cap, per column. */
  hidden: number[]
}

export function monthGrid(year: number, month: number, today: string): CalendarDay[] {
  const first = new Date(Date.UTC(year, month - 1, 1))
  const start = new Date(Date.UTC(year, month - 1, 1 - first.getUTCDay()))
  return Array.from({ length: CALENDAR_DAY_COUNT }, (_, index) => {
    const current = new Date(start)
    current.setUTCDate(start.getUTCDate() + index)
    const date = current.toISOString().slice(0, 10)
    return {
      date,
      day: current.getUTCDate(),
      inMonth: current.getUTCMonth() === month - 1,
      isToday: date === today,
      weekday: current.getUTCDay()
    }
  })
}

export function monthLabel(year: number, month: number): string {
  return `${year}年${month}月`
}

export function shiftMonth(
  year: number,
  month: number,
  delta: number
): { year: number; month: number } {
  const index = year * 12 + (month - 1) + delta
  return { year: Math.floor(index / 12), month: (index % 12 + 12) % 12 + 1 }
}

export function weekdayOf(isoDate: string): number {
  const [year, month, day] = isoDate.split('-').map((part) => Number(part))
  if (!year || !month || !day) return -1
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay()
}

/** Seven Sunday-to-Saturday days for the week view. */
export function weekGrid(anchor: string, today: string): CalendarDay[] {
  const [year, month, day] = anchor.split('-').map((part) => Number(part))
  if (!year || !month || !day) return []
  const anchorDate = new Date(Date.UTC(year, month - 1, day))
  const start = new Date(anchorDate)
  start.setUTCDate(anchorDate.getUTCDate() - anchorDate.getUTCDay())
  return Array.from({ length: 7 }, (_, index) => {
    const current = new Date(start)
    current.setUTCDate(start.getUTCDate() + index)
    const date = current.toISOString().slice(0, 10)
    return {
      date,
      day: current.getUTCDate(),
      inMonth: current.getUTCMonth() === month - 1,
      isToday: date === today,
      weekday: current.getUTCDay()
    }
  })
}

export function weekRangeLabel(days: readonly CalendarDay[]): string {
  const start = days[0]
  const end = days[6]
  if (!start || !end) return ''
  const [startYear, startMonth, startDay] = start.date.split('-').map((part) => Number(part))
  const [endYear, endMonth, endDay] = end.date.split('-').map((part) => Number(part))
  if (!startYear || !startMonth || !startDay || !endYear || !endMonth || !endDay) return ''
  if (startYear !== endYear) {
    return `${startYear}年${startMonth}月${startDay}日–${endYear}年${endMonth}月${endDay}日`
  }
  if (startMonth !== endMonth) {
    return `${startYear}年${startMonth}月${startDay}日–${endMonth}月${endDay}日`
  }
  return `${startYear}年${startMonth}月${startDay}日–${endDay}日`
}

interface TaskSpan {
  task: Task
  span: { start: string; end: string }
}

function taskSpans(tasks: readonly Task[], timeZone: string): TaskSpan[] {
  return tasks
    .map((task) => ({ task, span: taskDateSpan(task, timeZone) }))
    .filter((entry): entry is TaskSpan => entry.span !== null)
}

/**
 * Splits dated tasks into one week row and assigns non-overlapping lanes.
 * A range is clipped to the visible week and split at week boundaries.
 */
function layoutWeekFromSpans(
  spans: readonly TaskSpan[],
  weekDays: readonly CalendarDay[],
  week: number,
  maxLanes: number
): CalendarWeek {
  const weekStart = weekDays[0]?.date ?? ''
  const weekEnd = weekDays[6]?.date ?? ''
  const segments: Array<{
    task: Task
    startCol: number
    endCol: number
    continuesBefore: boolean
    continuesAfter: boolean
  }> = []

  for (const { task, span } of spans) {
    if (span.end < weekStart || span.start > weekEnd) continue
    const startDate = span.start < weekStart ? weekStart : span.start
    const endDate = span.end > weekEnd ? weekEnd : span.end
    const startCol = weekDays.findIndex((day) => day.date === startDate)
    const endCol = weekDays.findIndex((day) => day.date === endDate)
    if (startCol < 0 || endCol < 0) continue
    segments.push({
      task,
      startCol,
      endCol,
      continuesBefore: span.start < weekStart,
      continuesAfter: span.end > weekEnd
    })
  }

  segments.sort(
    (left, right) =>
      left.startCol - right.startCol ||
      right.endCol - left.endCol ||
      left.task.title.localeCompare(right.task.title, 'zh')
  )

  const laneEnds: number[] = []
  const placed = segments.map((segment) => {
    let lane = laneEnds.findIndex((end) => end < segment.startCol)
    if (lane === -1) {
      lane = laneEnds.length
      laneEnds.push(segment.endCol)
    } else {
      laneEnds[lane] = segment.endCol
    }
    return {
      key: `${segment.task.id}:${week}`,
      task: segment.task,
      week,
      startCol: segment.startCol,
      endCol: segment.endCol,
      lane,
      continuesBefore: segment.continuesBefore,
      continuesAfter: segment.continuesAfter
    }
  })

  const hidden = Array.from({ length: 7 }, () => 0)
  for (const bar of placed) {
    if (bar.lane < maxLanes) continue
    for (let col = bar.startCol; col <= bar.endCol; col += 1) {
      hidden[col] = (hidden[col] ?? 0) + 1
    }
  }

  return {
    days: weekDays.slice(0, 7),
    bars: placed.filter((bar) => bar.lane < maxLanes),
    hidden
  }
}

/** One week of Sunday-to-Saturday days, for the week view. */
export function layoutWeek(
  tasks: readonly Task[],
  days: readonly CalendarDay[],
  timeZone: string,
  maxLanes = 8
): CalendarWeek {
  return layoutWeekFromSpans(taskSpans(tasks, timeZone), days.slice(0, 7), 0, maxLanes)
}

/**
 * Splits dated tasks into six week rows and assigns non-overlapping lanes.
 */
export function layoutMonth(
  tasks: readonly Task[],
  days: readonly CalendarDay[],
  timeZone: string,
  maxLanes = 4
): CalendarWeek[] {
  const spans = taskSpans(tasks, timeZone)
  const weeks: CalendarWeek[] = []
  for (let week = 0; week < CALENDAR_WEEK_COUNT; week += 1) {
    weeks.push(
      layoutWeekFromSpans(spans, days.slice(week * 7, week * 7 + 7), week, maxLanes)
    )
  }
  return weeks
}
