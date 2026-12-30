import { describe, expect, it } from 'vitest'
import {
  MemoryWindowBehaviorBridge,
  defaultWindowSettings,
  normalizeWindowSettings
} from './window-behavior'

describe('window behavior settings', () => {
  it('defaults to hiding in the tray and silent autostart', () => {
    expect(defaultWindowSettings()).toEqual({
      closeBehavior: 'tray',
      autoStart: false,
      autoStartHidden: true
    })
  })

  it('normalizes valid and invalid values', () => {
    expect(
      normalizeWindowSettings({
        closeBehavior: 'ask',
        autoStart: true,
        autoStartHidden: false
      })
    ).toEqual({ closeBehavior: 'ask', autoStart: true, autoStartHidden: false })
    expect(
      normalizeWindowSettings({
        closeBehavior: 'minimize',
        autoStart: 'yes',
        autoStartHidden: null
      })
    ).toEqual(defaultWindowSettings())
    expect(normalizeWindowSettings(null)).toEqual(defaultWindowSettings())
  })

  it('persists updates through the memory bridge', async () => {
    const bridge = new MemoryWindowBehaviorBridge({
      closeBehavior: 'tray',
      autoStart: false,
      autoStartHidden: true
    })
    const updated = await bridge.update({
      closeBehavior: 'quit',
      autoStart: true,
      autoStartHidden: false
    })
    expect(updated).toEqual({
      closeBehavior: 'quit',
      autoStart: true,
      autoStartHidden: false
    })
    expect(await bridge.get()).toEqual(updated)
  })
})
