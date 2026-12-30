import { describe, expect, it } from 'vitest'
import { MemoryBridge, type DesktopBridge, type Habit, type HabitLog } from './api'
import {
  addDays,
  createHabitStore,
  currentStreak,
  dateInTimeZone,
  daySummary,
  emptyDraft,
  habitDayState,
  habitScheduledOn,
  habitStats,
  habitStreak,
  isLogDone,
  isValidDate,
  isValidTime,
  localDate,
  timeInTimeZone,
  type HabitDraft
} from './habits'

function habitFixture(overrides: Partial<Habit> = {}): Habit {
  return {
    id: 'habit-1',
    title: 'Read',
    scheduleType: 'daily',
    weekdays: null,
    targetQuantity: 1,
    unit: 'count',
    timeZone: 'Asia/Shanghai',
    pausedAt: null,
    version: 1,
    updatedAt: '',
    icon: '😊',
    goalType: 'once',
    startDate: '2026-01-01',
    durationDays: null,
    reminderTime: null,
    autoLog: true,
    ...overrides
  }
}

function logFixture(overrides: Partial<HabitLog> & { logDate: string }): HabitLog {
  return {
    id: `log-${overrides.logDate}`,
    habitId: 'habit-1',
    quantity: 1,
    status: 'done',
    version: 1,
    updatedAt: '',
    note: '',
    mood: null,
    ...overrides
  }
}

function draft(overrides: Partial<HabitDraft> = {}): HabitDraft {
  return { ...emptyDraft('2026-12-19'), title: 'Read', ...overrides }
}

function storeOptions(overrides: Record<string, unknown> = {}) {
  let counter = 0
  return {
    timeZone: () => 'Asia/Shanghai',
    now: () => new Date('2026-12-19T04:00:00Z'),
    newId: () => `habit-${++counter}`,
    ...overrides
  }
}

function bridgeWith(
  overrides: Partial<Record<keyof DesktopBridge, unknown>>,
  base: MemoryBridge = new MemoryBridge()
): DesktopBridge {
  return new Proxy(base, {
    get(target, property, receiver) {
      if (typeof property === 'string' && property in overrides) {
        const replacement = overrides[property as keyof DesktopBridge]
        return typeof replacement === 'function'
          ? (...args: unknown[]) => (replacement as (...input: unknown[]) => unknown)(...args)
          : replacement
      }
      const value = Reflect.get(target, property, receiver)
      return typeof value === 'function' ? value.bind(target) : value
    }
  })
}

describe('date helpers', () => {
  it('formats the local calendar date with padding', () => {
    expect(localDate(new Date(2026, 0, 5))).toBe('2026-01-05')
    expect(localDate(new Date(2026, 11, 31))).toBe('2026-12-31')
  })

  it('resolves zoned dates and wall-clock times', () => {
    const instant = new Date('2026-12-19T01:30:00Z')
    expect(dateInTimeZone('UTC', instant)).toBe('2026-12-19')
    expect(timeInTimeZone('UTC', instant)).toBe('01:30')
    expect(dateInTimeZone('Asia/Shanghai', instant)).toBe('2026-12-19')
    expect(timeInTimeZone('Asia/Shanghai', instant)).toBe('09:30')
    expect(dateInTimeZone('Invalid/Zone', instant)).toBe(localDate(instant))
  })

  it('adds days across month and year boundaries', () => {
    expect(addDays('2026-11-01', -1)).toBe('2026-10-31')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
  })

  it('validates calendar dates and reminder times', () => {
    expect(isValidDate('2026-12-19')).toBe(true)
    expect(isValidDate('2026-02-30')).toBe(false)
    expect(isValidDate('2026-13-01')).toBe(false)
    expect(isValidTime('08:05')).toBe(true)
    expect(isValidTime('24:00')).toBe(false)
    expect(isValidTime('8:05')).toBe(false)
  })
})

describe('habit scheduling and streak helpers', () => {
  it('honors daily, weekly and duration windows', () => {
    const daily = habitFixture({ startDate: '2026-12-10', durationDays: 7 })
    expect(habitScheduledOn(daily, '2026-12-09')).toBe(false)
    expect(habitScheduledOn(daily, '2026-12-10')).toBe(true)
    expect(habitScheduledOn(daily, '2026-12-16')).toBe(true)
    expect(habitScheduledOn(daily, '2026-12-17')).toBe(false)

    const weekly = habitFixture({ scheduleType: 'weekly', weekdays: [1, 3, 5] })
    expect(habitScheduledOn(weekly, '2026-12-14')).toBe(true) // Monday
    expect(habitScheduledOn(weekly, '2026-12-15')).toBe(false) // Tuesday
    expect(habitScheduledOn(weekly, '2026-12-18')).toBe(true) // Friday
    expect(habitScheduledOn(weekly, '2026-12-19')).toBe(false) // Saturday
  })

  it('counts consecutive qualifying calendar days with the legacy helper', () => {
    const logs = [
      logFixture({ logDate: '2026-11-09', quantity: 1 }),
      logFixture({ logDate: '2026-11-10', quantity: 2 }),
      logFixture({ logDate: '2026-11-11', quantity: 2 }),
      logFixture({ logDate: '2026-11-12', quantity: 2 })
    ]
    expect(currentStreak(logs, 2, '2026-11-12')).toBe(3)
    expect(currentStreak(logs, 1, '2026-11-12')).toBe(4)
    expect(currentStreak(logs, 3, '2026-11-12')).toBe(0)
  })

  it('skips unscheduled days for weekly habits', () => {
    const weekly = habitFixture({ scheduleType: 'weekly', weekdays: [1, 3, 5] })
    const logs = [
      logFixture({ logDate: '2026-12-14' }), // Mon
      logFixture({ logDate: '2026-12-16' }), // Wed
      logFixture({ logDate: '2026-12-18' }) // Fri
    ]
    expect(habitStreak(weekly, logs, '2026-12-19')).toBe(3)
    expect(habitStreak(weekly, logs.slice(2), '2026-12-19')).toBe(1)
    expect(habitStreak(weekly, logs.slice(0, 1), '2026-12-19')).toBe(0)
    expect(habitStreak(weekly, [], '2026-12-19')).toBe(0)
  })

  it('stops at the start date and counts ended habits from their last scheduled day', () => {
    const habit = habitFixture({ startDate: '2026-12-17' })
    const logs = [
      logFixture({ logDate: '2026-12-15' }),
      logFixture({ logDate: '2026-12-17' }),
      logFixture({ logDate: '2026-12-18' })
    ]
    expect(habitStreak(habit, logs, '2026-12-18')).toBe(2)

    const ended = habitFixture({ startDate: '2026-12-10', durationDays: 7 })
    expect(habitStreak(ended, [logFixture({ logDate: '2026-12-16' })], '2026-12-19')).toBe(1)
  })
})

describe('habit statistics', () => {
  it('aggregates monthly and total numbers for quantity goals', () => {
    const habit = habitFixture({
      title: 'Water',
      goalType: 'quantity',
      targetQuantity: 2,
      startDate: '2026-12-01'
    })
    const logs = [
      logFixture({ logDate: '2026-11-30', quantity: 2 }),
      logFixture({ logDate: '2026-12-17', quantity: 2 }),
      logFixture({ logDate: '2026-12-18', quantity: 1 }),
      logFixture({ logDate: '2026-12-19', quantity: 2 })
    ]
    const stats = habitStats(habit, logs, '2026-12-19')
    expect(stats.monthDoneDays).toBe(2)
    expect(stats.totalDoneDays).toBe(2)
    expect(stats.currentStreak).toBe(1)
    expect(stats.monthQuantity).toBe(4)
    expect(stats.totalQuantity).toBe(4)
    expect(stats.monthCompletionRate).toBe(Math.round((2 / 19) * 100))
  })

  it('classifies per-day cells and aggregates week strips', () => {
    const habit = habitFixture({
      goalType: 'quantity',
      targetQuantity: 3,
      startDate: '2026-12-17'
    })
    const logs = [
      logFixture({ logDate: '2026-12-17', quantity: 3 }),
      logFixture({ logDate: '2026-12-18', quantity: 2 }),
      logFixture({ logDate: '2026-12-19', quantity: 2, status: 'skipped' })
    ]
    expect(habitDayState(habit, logs, '2026-12-16', '2026-12-19')).toBe('empty')
    expect(habitDayState(habit, logs, '2026-12-17', '2026-12-19')).toBe('done')
    expect(habitDayState(habit, logs, '2026-12-18', '2026-12-19')).toBe('partial')
    expect(habitDayState(habit, logs, '2026-12-19', '2026-12-19')).toBe('none')
    expect(habitDayState(habit, logs, '2026-12-20', '2026-12-19')).toBe('future')

    const second = habitFixture({ id: 'habit-2', startDate: '2026-12-16' })
    const logsByHabit = { 'habit-1': logs, 'habit-2': [] as HabitLog[] }
    const none = daySummary([habit, second], logsByHabit, '2026-12-19')
    expect(none).toEqual({ scheduled: 2, completed: 0, status: 'none' })
    const partial = daySummary([habit, second], logsByHabit, '2026-12-17')
    expect(partial).toEqual({ scheduled: 2, completed: 1, status: 'partial' })
    const complete = daySummary([habit, second], { ...logsByHabit, 'habit-2': [logFixture({ logDate: '2026-12-17' })] }, '2026-12-17')
    expect(complete).toEqual({ scheduled: 2, completed: 2, status: 'complete' })
    const empty = daySummary([habit], logsByHabit, '2026-12-01')
    expect(empty).toEqual({ scheduled: 0, completed: 0, status: 'empty' })
  })
})

describe('habit store', () => {
  it('creates a habit with all form fields through the bridge', async () => {
    const bridge = new MemoryBridge()
    const store = createHabitStore(bridge, storeOptions())
    const created = await store.create(
      draft({
        title: ' Run ',
        icon: '🏃',
        scheduleType: 'weekly',
        weekdays: [5, 1, 3],
        goalType: 'quantity',
        targetQuantity: 3,
        startDate: '2026-12-01',
        durationDays: 30,
        reminderTime: '07:30',
        autoLog: false
      })
    )
    expect(created?.title).toBe('Run')
    expect(created?.icon).toBe('🏃')
    expect(created?.scheduleType).toBe('weekly')
    expect(created?.weekdays).toEqual([1, 3, 5])
    expect(created?.goalType).toBe('quantity')
    expect(created?.targetQuantity).toBe(3)
    expect(created?.startDate).toBe('2026-12-01')
    expect(created?.durationDays).toBe(30)
    expect(created?.reminderTime).toBe('07:30')
    expect(created?.autoLog).toBe(false)
    expect(store.habits.value).toHaveLength(1)
    expect(store.error.value).toBeNull()
  })

  it('normalizes once-daily targets and rejects invalid drafts without calling the bridge', async () => {
    let creates = 0
    const bridge = bridgeWith({
      createHabit: async (input: Parameters<DesktopBridge['createHabit']>[0]) => {
        creates += 1
        return new MemoryBridge().createHabit(input)
      }
    })
    const store = createHabitStore(bridge, storeOptions())
    const once = await store.create(draft({ goalType: 'once', targetQuantity: 9 }))
    expect(once?.targetQuantity).toBe(1)
    expect(creates).toBe(1)

    expect(await store.create(draft({ title: '   ' }))).toBeNull()
    expect(store.error.value).toBe('INVALID_HABIT')
    expect(await store.create(draft({ scheduleType: 'weekly', weekdays: [] }))).toBeNull()
    expect(await store.create(draft({ goalType: 'quantity', targetQuantity: 0 }))).toBeNull()
    expect(await store.create(draft({ reminderTime: '25:00' }))).toBeNull()
    expect(await store.create(draft({ durationDays: 0 }))).toBeNull()
    expect(await store.create(draft({ startDate: '2026-02-30' }))).toBeNull()
    expect(creates).toBe(1)
  })

  it('refreshes habits with full history and computes streaks and today logs', async () => {
    const bridge = new MemoryBridge()
    await bridge.createHabit({
      id: 'habit-1',
      title: 'Read',
      scheduleType: 'daily',
      targetQuantity: 2,
      unit: 'pages',
      timeZone: 'Asia/Shanghai',
      goalType: 'quantity',
      startDate: '2026-01-01'
    })
    for (const date of ['2026-11-10', '2026-11-11', '2026-12-19']) {
      await bridge.upsertHabitLog({ habitId: 'habit-1', logDate: date, quantity: 2, status: 'done' })
    }
    const store = createHabitStore(bridge, storeOptions())
    await store.refresh()
    expect(store.habits.value).toHaveLength(1)
    expect(store.logs.value['habit-1']).toHaveLength(3)
    expect(store.todayLogs.value['habit-1']?.logDate).toBe('2026-12-19')
    expect(store.streaks.value['habit-1']).toBe(1)
  })

  it('checks in, undoes and re-checks a once-daily habit', async () => {
    const bridge = new MemoryBridge()
    await bridge.createHabit({
      id: 'habit-1',
      title: 'Read',
      scheduleType: 'daily',
      targetQuantity: 1,
      unit: 'count',
      timeZone: 'Asia/Shanghai'
    })
    const store = createHabitStore(bridge, storeOptions())
    await store.refresh()
    const first = await store.checkIn('habit-1')
    expect(first?.completed).toBe(true)
    expect(first?.justCompleted).toBe(true)
    expect(first?.log.quantity).toBe(1)
    expect(store.todayLogs.value['habit-1']?.status).toBe('done')

    const undo = await store.checkIn('habit-1')
    expect(undo?.completed).toBe(false)
    expect(undo?.justCompleted).toBe(false)
    expect(undo?.log.quantity).toBe(0)
    expect(undo?.log.status).toBe('skipped')

    const again = await store.checkIn('habit-1')
    expect(again?.justCompleted).toBe(true)
    expect(again?.log.version).toBe(3)
  })

  it('increments quantity goals one step at a time before completing', async () => {
    const bridge = new MemoryBridge()
    await bridge.createHabit({
      id: 'habit-1',
      title: 'Water',
      scheduleType: 'daily',
      targetQuantity: 3,
      unit: 'count',
      timeZone: 'Asia/Shanghai',
      goalType: 'quantity',
      startDate: '2026-01-01'
    })
    const store = createHabitStore(bridge, storeOptions())
    await store.refresh()
    const one = await store.checkIn('habit-1')
    expect(one?.log.quantity).toBe(1)
    expect(one?.completed).toBe(false)
    const two = await store.checkIn('habit-1')
    expect(two?.log.quantity).toBe(2)
    expect(two?.justCompleted).toBe(false)
    const three = await store.checkIn('habit-1')
    expect(three?.log.quantity).toBe(3)
    expect(three?.completed).toBe(true)
    expect(three?.justCompleted).toBe(true)
    expect(store.streaks.value['habit-1']).toBe(1)

    const backfill = await store.checkIn('habit-1', '2026-12-18')
    expect(backfill?.date).toBe('2026-12-18')
    expect(store.logs.value['habit-1']).toHaveLength(2)
  })

  it('saves a trimmed journal without bumping the log version', async () => {
    const bridge = new MemoryBridge()
    await bridge.createHabit({
      id: 'habit-1',
      title: 'Read',
      scheduleType: 'daily',
      targetQuantity: 1,
      unit: 'count',
      timeZone: 'Asia/Shanghai'
    })
    const store = createHabitStore(bridge, storeOptions())
    await store.refresh()
    await store.checkIn('habit-1')
    const versionBefore = store.todayLogs.value['habit-1']?.version
    expect(await store.saveJournal('habit-1', '2026-12-19', '  felt calm  ', 5)).toBe(true)
    expect(store.todayLogs.value['habit-1']?.note).toBe('felt calm')
    expect(store.todayLogs.value['habit-1']?.mood).toBe(5)
    expect(store.todayLogs.value['habit-1']?.version).toBe(versionBefore)
    expect(await store.saveJournal('habit-1', '2026-12-19', '', 9)).toBe(false)
    expect(store.error.value).toBe('INVALID_HABIT_LOG')
    expect(await store.saveJournal('habit-1', '2026-12-18', '', null)).toBe(false)
    expect(store.error.value).toBe('HABIT_JOURNAL_FAILED')
  })

  it('updates details, patched flags, pause state and deletes a habit', async () => {
    const bridge = new MemoryBridge()
    await bridge.createHabit({
      id: 'habit-1',
      title: 'Read',
      scheduleType: 'daily',
      targetQuantity: 1,
      unit: 'count',
      timeZone: 'Asia/Shanghai'
    })
    const store = createHabitStore(bridge, storeOptions())
    await store.refresh()
    expect(
      await store.updateHabit('habit-1', {
        ...draft(),
        title: 'Read daily',
        icon: '📚',
        goalType: 'quantity',
        targetQuantity: 20,
        scheduleType: 'weekly',
        weekdays: [1, 6],
        durationDays: 100,
        reminderTime: '21:00',
        autoLog: false
      })
    ).toBe(true)
    const updated = store.habits.value[0]
    expect(updated?.title).toBe('Read daily')
    expect(updated?.icon).toBe('📚')
    expect(updated?.goalType).toBe('quantity')
    expect(updated?.targetQuantity).toBe(20)
    expect(updated?.scheduleType).toBe('weekly')
    expect(updated?.weekdays).toEqual([1, 6])
    expect(updated?.durationDays).toBe(100)
    expect(updated?.reminderTime).toBe('21:00')
    expect(updated?.autoLog).toBe(false)

    expect(await store.updateHabit('habit-1', { ...draft(), title: '  ' })).toBe(false)
    expect(store.error.value).toBe('INVALID_HABIT')

    expect(await store.updatePatch('habit-1', { autoLog: true })).toBe(true)
    expect(store.habits.value[0]?.autoLog).toBe(true)

    expect(await store.togglePause('habit-1')).toBe(true)
    expect(store.habits.value[0]?.pausedAt).not.toBeNull()
    expect(await store.togglePause('habit-1')).toBe(true)
    expect(store.habits.value[0]?.pausedAt).toBeNull()

    expect(await store.remove('habit-1')).toBe(true)
    expect(store.habits.value).toHaveLength(0)
    expect(store.logs.value['habit-1']).toBeUndefined()
  })

  it('reports bridge failures for check-in, update and delete', async () => {
    const bridge = new MemoryBridge()
    await bridge.createHabit({
      id: 'habit-1',
      title: 'Read',
      scheduleType: 'daily',
      targetQuantity: 1,
      unit: 'count',
      timeZone: 'Asia/Shanghai'
    })
    const failing = bridgeWith(
      {
        upsertHabitLog: async () => {
          throw new Error('offline')
        },
        updateHabit: async () => {
          throw new Error('offline')
        },
        deleteHabit: async () => {
          throw new Error('offline')
        }
      },
      bridge
    )
    const store = createHabitStore(failing, storeOptions())
    await store.refresh()
    expect(await store.checkIn('habit-1')).toBeNull()
    expect(store.error.value).toBe('CHECK_IN_FAILED')
    expect(await store.checkIn('missing')).toBeNull()
    expect(store.error.value).toBe('HABIT_NOT_FOUND')
    expect(await store.updateHabit('habit-1', draft())).toBe(false)
    expect(store.error.value).toBe('HABIT_UPDATE_FAILED')
    expect(await store.remove('habit-1')).toBe(false)
    expect(store.error.value).toBe('HABIT_DELETE_FAILED')
  })

  it('reports refresh failures', async () => {
    const failing = bridgeWith({
      listHabits: async () => {
        throw new Error('offline')
      }
    })
    const store = createHabitStore(failing, storeOptions())
    await store.refresh()
    expect(store.error.value).toBe('HABITS_LOAD_FAILED')
  })

  it('exports a versioned empty conflict ledger from the memory bridge', async () => {
    const bridge = new MemoryBridge()
    const parsed = JSON.parse(await bridge.exportConflicts())
    expect(parsed.schema_version).toBe('conflict-ledger-v1')
    expect(parsed.conflicts).toEqual([])
  })
})

describe('isLogDone', () => {
  it('requires a done status at or above the target', () => {
    const habit = { targetQuantity: 2 }
    expect(isLogDone(habit, logFixture({ logDate: '2026-12-19', quantity: 2 }))).toBe(true)
    expect(isLogDone(habit, logFixture({ logDate: '2026-12-19', quantity: 1 }))).toBe(false)
    expect(isLogDone(habit, logFixture({ logDate: '2026-12-19', quantity: 2, status: 'skipped' }))).toBe(false)
    expect(isLogDone(habit, null)).toBe(false)
  })
})
