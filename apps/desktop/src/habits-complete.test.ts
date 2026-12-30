import { describe, expect, it } from 'vitest'
import { MemoryBridge } from './api'
import { createHabitStore } from './habits'

describe('habit completeToday', () => {
  it('marks a quantity goal complete in one step without repeating the write', async () => {
    const bridge = new MemoryBridge()
    await bridge.createHabit({
      id: 'habit-1',
      title: 'Water',
      scheduleType: 'daily',
      targetQuantity: 4,
      unit: 'count',
      timeZone: 'Asia/Shanghai',
      goalType: 'quantity'
    })
    const store = createHabitStore(bridge, {
      timeZone: () => 'Asia/Shanghai',
      now: () => new Date('2026-12-20T04:00:00Z')
    })
    await store.refresh()
    await store.checkIn('habit-1')
    expect(store.todayLogs.value['habit-1']?.quantity).toBe(1)

    const completed = await store.completeToday('habit-1')
    expect(completed?.completed).toBe(true)
    expect(completed?.justCompleted).toBe(true)
    expect(completed?.log.quantity).toBe(4)
    expect(completed?.log.status).toBe('done')
    expect(store.todayLogs.value['habit-1']?.quantity).toBe(4)

    const again = await store.completeToday('habit-1')
    expect(again?.completed).toBe(true)
    expect(again?.justCompleted).toBe(false)
    expect(again?.log.version).toBe(completed?.log.version)
  })
})
