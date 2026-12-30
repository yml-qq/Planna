import { describe, expect, it } from 'vitest'
import { MemoryReminderBridge } from './bridge'
import { defaultReminderSettings, normalizeReminderSettings, type ReminderEvent } from './types'

describe('MemoryReminderBridge', () => {
  it('persists settings updates in memory', async () => {
    const bridge = new MemoryReminderBridge(defaultReminderSettings())
    const next = normalizeReminderSettings({
      ...defaultReminderSettings(),
      systemNotifications: false,
      quietHours: { enabled: true, start: '23:00', end: '06:30', mode: 'delay' }
    })
    const snapshot = await bridge.updateSettings(next)
    expect(snapshot.settings.systemNotifications).toBe(false)
    expect(snapshot.settings.quietHours).toEqual({
      enabled: true,
      start: '23:00',
      end: '06:30',
      mode: 'delay'
    })
    expect((await bridge.snapshot()).settings).toEqual(next)
  })

  it('emits test reminder events and unsubscribes cleanly', async () => {
    const bridge = new MemoryReminderBridge(defaultReminderSettings())
    const received: ReminderEvent[] = []
    const unsubscribe = await bridge.onFired((event) => received.push(event))
    await bridge.test()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(received).toHaveLength(1)
    expect(received[0]?.title).toBe('测试提醒')
    expect(received[0]?.presentation).toBe('popup')
    expect(received[0]?.deliveryKey.startsWith('test:')).toBe(true)

    unsubscribe()
    await bridge.test()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(received).toHaveLength(1)
  })

  it('normalizes partial settings', () => {
    const settings = normalizeReminderSettings({ systemNotifications: false })
    expect(settings.systemNotifications).toBe(false)
    expect(settings.soundEnabled).toBe(true)
    expect(settings.quietHours.start).toBe('22:00')
    expect(settings.snoozePresets).toEqual([10, 30, 60])
  })

  it('persists the reminder sound toggle', async () => {
    const bridge = new MemoryReminderBridge(defaultReminderSettings())
    const next = normalizeReminderSettings({
      ...defaultReminderSettings(),
      soundEnabled: false
    })
    const snapshot = await bridge.updateSettings(next)
    expect(snapshot.settings.soundEnabled).toBe(false)
    expect((await bridge.snapshot()).settings.soundEnabled).toBe(false)
  })
})
