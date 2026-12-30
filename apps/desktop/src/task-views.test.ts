import { describe, expect, it } from 'vitest'
import type { Task } from './api'
import {
  addCalendarDays,
  filterTasks,
  formatTaskClock,
  formatTaskDate,
  isTaskOverdue,
  localDateInZone,
  taskDueDate,
  taskScheduleLabel,
  taskTodoDate
} from './task-views'

function task(partial: Partial<Task> & Pick<Task, 'id' | 'title'>): Task {
  return {
    listId: 'list-inbox',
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
const morning = new Date('2026-12-02T01:00:00Z')

describe('task due dates', () => {
  it('keeps an all-day local date and does not shift it by time zone', () => {
    const item = task({
      id: 'all-day',
      title: '全天',
      allDay: true,
      dueAt: null,
      dueLocalDate: '2026-12-02'
    })
    expect(taskDueDate(item, 'America/New_York')).toBe('2026-12-02')
  })

  it('places an absolute instant on the viewer calendar day, including a DST boundary', () => {
    expect(localDateInZone(new Date('2026-12-02T16:00:00Z'), zone)).toBe('2026-12-03')
    expect(localDateInZone(new Date('2026-12-02T15:59:00Z'), zone)).toBe('2026-12-02')
    expect(localDateInZone(new Date('2026-03-08T06:30:00Z'), 'America/New_York')).toBe('2026-03-08')
    expect(localDateInZone(new Date('2026-03-08T04:30:00Z'), 'America/New_York')).toBe('2026-03-07')
    expect(addCalendarDays('2026-03-08', 6)).toBe('2026-03-14')
  })

  it('formats a local clock label for timed tasks and reminders', () => {
    const instant = new Date(2026, 11, 9, 9, 5)
    expect(formatTaskClock(instant.toISOString())).toBe('9时05分')
    expect(formatTaskClock(null)).toBe('')
    expect(formatTaskClock('not-a-date')).toBe('')
  })
})

describe('task to-do dates', () => {
  it('uses the start date for a task with a time range', () => {
    const ranged = task({
      id: 'range',
      title: '跨天时间段',
      startAt: '2026-12-03T01:00:00Z',
      dueAt: '2026-12-04T10:00:00Z'
    })
    expect(taskTodoDate(ranged, zone)).toBe('2026-12-03')
    expect(taskDueDate(ranged, zone)).toBe('2026-12-04')
  })

  it('uses the start instant calendar day even when the range crosses midnight', () => {
    const ranged = task({
      id: 'midnight',
      title: '跨午夜',
      startAt: '2026-12-02T15:30:00Z',
      dueAt: '2026-12-02T17:00:00Z'
    })
    expect(taskTodoDate(ranged, zone)).toBe('2026-12-02')
  })

  it('keeps the due date for all-day and due-only tasks', () => {
    const allDay = task({
      id: 'all-day',
      title: '全天',
      allDay: true,
      dueLocalDate: '2026-12-02'
    })
    const dueOnly = task({ id: 'due-only', title: '截止', dueAt: '2026-12-04T10:00:00Z' })
    expect(taskTodoDate(allDay, zone)).toBe('2026-12-02')
    expect(taskTodoDate(dueOnly, zone)).toBe('2026-12-04')
  })
})

describe('task overdue rules', () => {
  const afternoon = new Date('2026-12-02T10:00:00Z')

  it('does not mark a timed task overdue until its local due date has passed', () => {
    const dueToday = task({
      id: 'due-today',
      title: '今天上午',
      dueAt: '2026-12-02T01:00:00Z'
    })
    const dueYesterday = task({
      id: 'due-yesterday',
      title: '昨天',
      dueAt: '2026-12-01T15:00:00Z'
    })
    expect(isTaskOverdue(dueToday, zone, afternoon)).toBe(false)
    expect(isTaskOverdue(dueYesterday, zone, afternoon)).toBe(true)
  })

  it('uses the end date for a time range and ignores reminder time', () => {
    const rangeEndingToday = task({
      id: 'range-today',
      title: '今天结束',
      startAt: '2026-12-01T01:00:00Z',
      dueAt: '2026-12-02T01:00:00Z',
      reminderAt: '2026-12-01T00:00:00Z'
    })
    const rangeEndingYesterday = task({
      id: 'range-yesterday',
      title: '昨天结束',
      startAt: '2026-11-30T01:00:00Z',
      dueAt: '2026-12-01T10:00:00Z'
    })
    const reminderOnly = task({
      id: 'reminder-only',
      title: '只有提醒',
      reminderAt: '2026-12-01T00:00:00Z'
    })
    expect(isTaskOverdue(rangeEndingToday, zone, afternoon)).toBe(false)
    expect(isTaskOverdue(rangeEndingYesterday, zone, afternoon)).toBe(true)
    expect(isTaskOverdue(reminderOnly, zone, afternoon)).toBe(false)
  })

  it('uses local dates for all-day tasks and ignores done or archived ones', () => {
    const allDayToday = task({
      id: 'all-day-today',
      title: '全天今天',
      allDay: true,
      dueLocalDate: '2026-12-02'
    })
    const allDayYesterday = task({
      id: 'all-day-yesterday',
      title: '全天昨天',
      allDay: true,
      dueLocalDate: '2026-12-01'
    })
    const doneYesterday = task({
      id: 'done-yesterday',
      title: '已完成',
      status: 'done',
      allDay: true,
      dueLocalDate: '2026-12-01'
    })
    expect(isTaskOverdue(allDayToday, zone, afternoon)).toBe(false)
    expect(isTaskOverdue(allDayYesterday, zone, afternoon)).toBe(true)
    expect(isTaskOverdue(doneYesterday, zone, afternoon)).toBe(false)
  })
})

describe('task date labels', () => {
  const labelNow = new Date('2026-12-09T01:00:00Z')
  const labelToday = '2026-12-09'

  it('prefers 今天/昨天/明天/后天, then this week weekday, then month/day and year', () => {
    expect(formatTaskDate('2026-12-09', labelToday)).toBe('今天')
    expect(formatTaskDate('2026-12-08', labelToday)).toBe('昨天')
    expect(formatTaskDate('2026-12-10', labelToday)).toBe('明天')
    expect(formatTaskDate('2026-12-11', labelToday)).toBe('后天')
    expect(formatTaskDate('2026-12-07', labelToday)).toBe('周一')
    expect(formatTaskDate('2026-12-12', labelToday)).toBe('周六')
    expect(formatTaskDate('2026-12-13', labelToday)).toBe('周日')
    expect(formatTaskDate('2026-12-14', labelToday)).toBe('12月14日')
    expect(formatTaskDate('2027-01-05', labelToday)).toBe('2027年1月5日')
    expect(formatTaskDate('2025-12-31', labelToday)).toBe('2025年12月31日')
  })

  it('shows both ends of a time range with the same date rules', () => {
    const spanning = task({
      id: 'spanning',
      title: '跨天',
      startAt: '2026-12-08T02:00:00Z',
      dueAt: '2026-12-10T10:00:00Z'
    })
    const sameDay = task({
      id: 'same-day',
      title: '当天',
      startAt: '2026-12-09T02:00:00Z',
      dueAt: '2026-12-09T10:00:00Z'
    })
    const thisWeek = task({
      id: 'this-week',
      title: '本周',
      startAt: '2026-12-11T02:00:00Z',
      dueAt: '2026-12-13T10:00:00Z'
    })
    const acrossWeek = task({
      id: 'across-week',
      title: '跨周',
      startAt: '2026-12-13T02:00:00Z',
      dueAt: '2026-12-14T10:00:00Z'
    })
    const acrossYear = task({
      id: 'across-year',
      title: '跨年',
      startAt: '2026-12-31T02:00:00Z',
      dueAt: '2027-01-02T10:00:00Z'
    })
    expect(taskScheduleLabel(spanning, zone, labelNow)).toBe('昨天–明天')
    expect(taskScheduleLabel(sameDay, zone, labelNow)).toBe('今天')
    expect(taskScheduleLabel(thisWeek, zone, labelNow)).toBe('后天–周日')
    expect(taskScheduleLabel(acrossWeek, zone, labelNow)).toBe('周日–12月14日')
    expect(taskScheduleLabel(acrossYear, zone, labelNow)).toBe('12月31日–2027年1月2日')
  })

  it('uses the same rules for a single due date', () => {
    const dayAfterTomorrow = task({
      id: 'day-after-tomorrow',
      title: '后天',
      dueAt: '2026-12-11T10:00:00Z'
    })
    const weekend = task({ id: 'weekend', title: '周六', dueAt: '2026-12-12T10:00:00Z' })
    const nextYear = task({ id: 'next-year', title: '明年', dueAt: '2027-01-05T10:00:00Z' })
    expect(taskScheduleLabel(dayAfterTomorrow, zone, labelNow)).toBe('后天')
    expect(taskScheduleLabel(weekend, zone, labelNow)).toBe('周六')
    expect(taskScheduleLabel(nextYear, zone, labelNow)).toBe('2027年1月5日')
  })
})

describe('task views', () => {
  const tasks = [
    task({ id: 'inbox', title: '收集' }),
    task({ id: 'other', title: '清单项', listId: 'list-work' }),
    task({ id: 'today', title: '今天下午', dueAt: '2026-12-02T06:00:00Z' }),
    task({ id: 'tomorrow', title: '明天', dueAt: '2026-12-02T16:30:00Z' }),
    task({ id: 'later', title: '下周', dueAt: '2026-12-10T02:00:00Z' }),
    task({ id: 'all-day', title: '全天今天', allDay: true, dueLocalDate: '2026-12-02', dueAt: null }),
    task({ id: 'high', title: '高', priority: 3, dueAt: null }),
    task({ id: 'mid', title: '中', priority: 2 }),
    task({ id: 'done', title: '已完成今天', status: 'done', dueAt: '2026-12-02T03:00:00Z' }),
    task({ id: 'archived', title: '归档', status: 'archived' })
  ]

  function run(view: Parameters<typeof filterTasks>[1]['view'], extra: Partial<Parameters<typeof filterTasks>[1]> = {}) {
    return filterTasks(tasks, {
      view,
      timeZone: zone,
      now: morning,
      query: '',
      status: 'open',
      ...extra
    }).map((item) => item.id)
  }

  it('returns an empty list when nothing matches', () => {
    expect(run('today', { query: '不存在' })).toEqual([])
    expect(filterTasks([], { view: 'all', timeZone: zone, now: morning, query: '', status: 'all' })).toEqual([])
  })

  it('filters inbox, today, the next 7 days, lists, high priority and unscheduled', () => {
    expect(run('inbox')).toEqual(['today', 'all-day', 'tomorrow', 'later', 'high', 'inbox', 'mid'])
    expect(run('today')).toEqual(['today', 'all-day'])
    expect(run('next7')).toEqual(['today', 'all-day', 'tomorrow'])
    expect(run('list', { listId: 'list-work' })).toEqual(['other'])
    expect(run('high')).toEqual(['high'])
    expect(run('unscheduled').slice().sort()).toEqual(['high', 'inbox', 'mid', 'other'])
  })

  it('treats the top two priority levels as high priority', () => {
    const urgent = task({ id: 'urgent', title: '紧急', priority: 4 })
    const high = task({ id: 'high', title: '高', priority: 3 })
    const medium = task({ id: 'medium', title: '中', priority: 2 })
    const result = filterTasks([urgent, high, medium], {
      view: 'high',
      timeZone: zone,
      now: morning,
      query: '',
      status: 'all'
    })
    expect(result.map((item) => item.id).sort()).toEqual(['high', 'urgent'])
  })

  it('filters and sorts a timed range by its start date', () => {
    const tomorrow = task({
      id: 'range',
      title: '跨天时间段',
      startAt: '2026-12-03T02:00:00Z',
      dueAt: '2026-12-05T10:00:00Z'
    })
    const ongoing = task({
      id: 'ongoing',
      title: '进行中',
      startAt: '2026-12-02T02:00:00Z',
      dueAt: '2026-12-09T10:00:00Z'
    })
    const query = {
      timeZone: zone,
      now: morning,
      query: '',
      status: 'open' as const
    }
    expect(filterTasks([tomorrow, ongoing], { ...query, view: 'today' }).map((item) => item.id)).toEqual([
      'ongoing'
    ])
    expect(filterTasks([tomorrow, ongoing], { ...query, view: 'next7' }).map((item) => item.id)).toEqual([
      'ongoing',
      'range'
    ])
    expect(filterTasks([tomorrow], { ...query, view: 'unscheduled' })).toEqual([])
    expect(filterTasks([tomorrow, ongoing], { ...query, view: 'all' }).map((item) => item.id)).toEqual([
      'ongoing',
      'range'
    ])
  })

  it('keeps a time range in today and next 7 days until it ends', () => {
    const spanning = task({
      id: 'spanning',
      title: '昨天开始',
      startAt: '2026-12-01T02:00:00Z',
      dueAt: '2026-12-03T10:00:00Z'
    })
    const ended = task({
      id: 'ended',
      title: '已结束',
      startAt: '2026-11-30T02:00:00Z',
      dueAt: '2026-12-01T10:00:00Z'
    })
    const future = task({
      id: 'future',
      title: '下周',
      startAt: '2026-12-10T02:00:00Z',
      dueAt: '2026-12-12T10:00:00Z'
    })
    const query = {
      timeZone: zone,
      now: morning,
      query: '',
      status: 'open' as const
    }
    expect(taskTodoDate(spanning, zone)).toBe('2026-12-01')
    expect(
      filterTasks([spanning, ended, future], { ...query, view: 'today' }).map((item) => item.id)
    ).toEqual(['spanning'])
    expect(
      filterTasks([spanning, ended, future], { ...query, view: 'next7' }).map((item) => item.id)
    ).toEqual(['spanning'])
  })

  it('applies search and status without dropping the view', () => {
    expect(run('all', { query: '今天', status: 'all' })).toEqual(['today', 'all-day', 'done'])
    expect(run('today', { status: 'done' })).toEqual(['done'])
    expect(run('all', { status: 'all' })).toContain('archived')
  })
})
