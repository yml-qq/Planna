import { describe, expect, it } from 'vitest'
import type { Task } from './api'
import {
  layoutMonth,
  layoutWeek,
  monthGrid,
  monthLabel,
  shiftMonth,
  weekGrid,
  weekRangeLabel,
  weekdayOf
} from './calendar-month'
import { taskDateSpan } from './task-views'

function task(partial: Partial<Task> & Pick<Task, 'id' | 'title'>): Task {
  return {
    listId: 'list-work',
    description: '',
    status: 'todo',
    version: 1,
    priority: 0,
    allDay: false,
    timeZone: 'Asia/Shanghai',
    startAt: null,
    dueAt: null,
    dueLocalDate: null,
    reminderAt: null,
    ...partial
  }
}

const zone = 'Asia/Shanghai'
const today = '2026-12-09'

describe('month grid', () => {
  it('builds six Sunday-first weeks around the month', () => {
    const days = monthGrid(2026, 12, today)
    expect(days).toHaveLength(42)
    expect(days[0]).toMatchObject({ date: '2026-11-29', weekday: 0, inMonth: false })
    expect(days[2]).toMatchObject({ date: '2026-12-01', weekday: 2, inMonth: true })
    expect(days[10]).toMatchObject({ date: '2026-12-09', weekday: 3, isToday: true })
    expect(days[41]).toMatchObject({ date: '2027-01-09', weekday: 6, inMonth: false })
  })

  it('shifts months across year boundaries', () => {
    expect(shiftMonth(2026, 12, 1)).toEqual({ year: 2027, month: 1 })
    expect(shiftMonth(2026, 1, -1)).toEqual({ year: 2025, month: 12 })
    expect(monthLabel(2026, 12)).toBe('2026年12月')
    expect(weekdayOf(today)).toBe(3)
  })
})

describe('week grid', () => {
  it('builds a Sunday-to-Saturday week and labels its range', () => {
    const days = weekGrid('2026-12-09', '2026-12-09')
    expect(days).toHaveLength(7)
    expect(days[0]).toMatchObject({ date: '2026-12-06', weekday: 0 })
    expect(days[3]).toMatchObject({ date: '2026-12-09', weekday: 3, isToday: true })
    expect(days[6]).toMatchObject({ date: '2026-12-12', weekday: 6 })
    expect(weekRangeLabel(days)).toBe('2026年12月6日–12日')
  })

  it('labels a range that crosses a month or year', () => {
    const crossMonth = weekGrid('2026-11-30', '2026-11-30')
    const crossYear = weekGrid('2027-01-01', '2027-01-01')
    expect(weekRangeLabel(crossMonth)).toBe('2026年11月29日–12月5日')
    expect(weekRangeLabel(crossYear)).toBe('2026年12月27日–2027年1月2日')
  })
})

describe('task calendar spans', () => {
  it('uses local calendar dates for a time range', () => {
    const ranged = task({
      id: 'range',
      title: '跨天',
      startAt: '2026-12-08T16:30:00Z',
      dueAt: '2026-12-10T10:00:00Z'
    })
    expect(taskDateSpan(ranged, zone)).toEqual({ start: '2026-12-09', end: '2026-12-10' })
  })

  it('treats all-day, due-only, start-only and undated tasks as single dates or empty', () => {
    const allDay = task({
      id: 'all-day',
      title: '全天',
      allDay: true,
      dueLocalDate: '2026-12-09'
    })
    const dueOnly = task({ id: 'due', title: '截止', dueAt: '2026-12-10T10:00:00Z' })
    const startOnly = task({ id: 'start', title: '开始', startAt: '2026-12-08T02:00:00Z' })
    const undated = task({ id: 'none', title: '未安排' })
    expect(taskDateSpan(allDay, zone)).toEqual({ start: '2026-12-09', end: '2026-12-09' })
    expect(taskDateSpan(dueOnly, zone)).toEqual({ start: '2026-12-10', end: '2026-12-10' })
    expect(taskDateSpan(startOnly, zone)).toEqual({ start: '2026-12-08', end: '2026-12-08' })
    expect(taskDateSpan(undated, zone)).toBeNull()
  })
})

describe('week layout', () => {
  it('lays out a week with multi-day ranges and overlaps', () => {
    const days = weekGrid('2026-12-09', '2026-12-09')
    const week = layoutWeek(
      [
        task({
          id: 'range',
          title: '跨天',
          startAt: '2026-12-09T02:00:00Z',
          dueAt: '2026-12-11T10:00:00Z'
        }),
        task({ id: 'single', title: '单日', dueLocalDate: '2026-12-09' }),
        task({
          id: 'cross',
          title: '跨周',
          startAt: '2026-12-12T02:00:00Z',
          dueAt: '2026-12-14T10:00:00Z'
        })
      ],
      days,
      zone
    )
    const byId = new Map(week.bars.map((bar) => [bar.task.id, bar]))
    expect(byId.get('range')).toMatchObject({ startCol: 3, endCol: 5, lane: 0 })
    expect(byId.get('single')).toMatchObject({ startCol: 3, endCol: 3, lane: 1 })
    expect(byId.get('cross')).toMatchObject({
      startCol: 6,
      endCol: 6,
      lane: 0,
      continuesAfter: true
    })
  })

  it('counts tasks hidden by the week lane cap', () => {
    const days = weekGrid('2026-12-09', '2026-12-09')
    const week = layoutWeek(
      [
        task({ id: 'a', title: 'A', dueLocalDate: '2026-12-09' }),
        task({ id: 'b', title: 'B', dueLocalDate: '2026-12-09' })
      ],
      days,
      zone,
      1
    )
    expect(week.bars).toHaveLength(1)
    expect(week.hidden[3]).toBe(1)
  })
})

describe('month layout', () => {
  it('places single-day tasks in the matching column', () => {
    const days = monthGrid(2026, 12, today)
    const weeks = layoutMonth(
      [task({ id: 'a', title: 'A', dueLocalDate: '2026-12-02' })],
      days,
      zone
    )
    expect(weeks[0]?.bars).toHaveLength(1)
    expect(weeks[0]?.bars[0]).toMatchObject({
      startCol: 3,
      endCol: 3,
      lane: 0,
      continuesBefore: false,
      continuesAfter: false
    })
  })

  it('stacks overlapping ranges and keeps non-overlapping tasks in the first lane', () => {
    const days = monthGrid(2026, 12, today)
    const weeks = layoutMonth(
      [
        task({ id: 'single', title: '单日', dueLocalDate: '2026-12-02' }),
        task({
          id: 'range',
          title: '范围',
          startAt: '2026-12-02T02:00:00Z',
          dueAt: '2026-12-04T10:00:00Z'
        }),
        task({ id: 'later', title: '稍后', dueLocalDate: '2026-12-05' })
      ],
      days,
      zone
    )
    const bars = weeks[0]?.bars ?? []
    const byId = new Map(bars.map((bar) => [bar.task.id, bar]))
    expect(byId.get('range')).toMatchObject({ startCol: 3, endCol: 5, lane: 0 })
    expect(byId.get('single')).toMatchObject({ startCol: 3, endCol: 3, lane: 1 })
    expect(byId.get('later')).toMatchObject({ startCol: 6, endCol: 6, lane: 0 })
  })

  it('splits a range at week boundaries and marks continuation', () => {
    const days = monthGrid(2026, 12, today)
    const weeks = layoutMonth(
      [
        task({
          id: 'cross',
          title: '跨周',
          startAt: '2026-12-04T02:00:00Z',
          dueAt: '2026-12-08T10:00:00Z'
        })
      ],
      days,
      zone
    )
    expect(weeks[0]?.bars[0]).toMatchObject({
      startCol: 5,
      endCol: 6,
      continuesBefore: false,
      continuesAfter: true
    })
    expect(weeks[1]?.bars[0]).toMatchObject({
      startCol: 0,
      endCol: 2,
      continuesBefore: true,
      continuesAfter: false
    })
  })

  it('clips tasks to the visible grid and counts lanes hidden by the cap', () => {
    const days = monthGrid(2026, 12, today)
    const weeks = layoutMonth(
      [
        task({ id: 'a', title: 'A', dueLocalDate: '2026-12-02' }),
        task({ id: 'b', title: 'B', dueLocalDate: '2026-12-02' }),
        task({ id: 'outside', title: '网格外', dueLocalDate: '2027-02-01' }),
        task({ id: 'none', title: '未安排' })
      ],
      days,
      zone,
      1
    )
    expect(weeks[0]?.bars).toHaveLength(1)
    expect(weeks[0]?.hidden[3]).toBe(1)
    expect(weeks.flatMap((week) => week.bars).some((bar) => bar.task.id === 'outside')).toBe(false)
    expect(weeks.flatMap((week) => week.bars).some((bar) => bar.task.id === 'none')).toBe(false)
  })
})
