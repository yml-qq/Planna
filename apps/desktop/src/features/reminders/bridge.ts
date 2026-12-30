import {
  normalizeReminderSettings,
  type ReminderEvent,
  type ReminderPermission,
  type ReminderSettings,
  type ReminderSnapshot
} from './types'

export interface ReminderBridge {
  snapshot(): Promise<ReminderSnapshot>
  updateSettings(settings: ReminderSettings): Promise<ReminderSnapshot>
  snooze(deliveryKey: string, minutes: number): Promise<void>
  markRead(deliveryKey: string): Promise<void>
  requestPermission(): Promise<ReminderPermission>
  test(): Promise<void>
  onFired(handler: (event: ReminderEvent) => void): Promise<() => void>
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

class TauriReminderBridge implements ReminderBridge {
  private async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
    const module = await import('@tauri-apps/api/core')
    return module.invoke<T>(command, args)
  }

  async snapshot(): Promise<ReminderSnapshot> {
    return this.invoke<ReminderSnapshot>('reminder_snapshot')
  }

  async updateSettings(settings: ReminderSettings): Promise<ReminderSnapshot> {
    return this.invoke<ReminderSnapshot>('reminder_settings_update', { settings })
  }

  async snooze(deliveryKey: string, minutes: number): Promise<void> {
    await this.invoke<void>('reminder_snooze', { deliveryKey, minutes })
  }

  async markRead(deliveryKey: string): Promise<void> {
    await this.invoke<void>('reminder_mark_read', { deliveryKey })
  }

  async requestPermission(): Promise<ReminderPermission> {
    return this.invoke<ReminderPermission>('reminder_permission_request')
  }

  async test(): Promise<void> {
    await this.invoke<void>('reminder_test')
  }

  async onFired(handler: (event: ReminderEvent) => void): Promise<() => void> {
    let disposed = false
    let unlisten: (() => void) | null = null
    try {
      const module = await import('@tauri-apps/api/event')
      const stop = await module.listen<ReminderEvent>('reminder://fired', (event) =>
        handler(event.payload)
      )
      if (disposed) stop()
      else unlisten = stop
    } catch {
      // Event bridge unavailable: popups still appear from reminder_snapshot.
    }
    return () => {
      disposed = true
      unlisten?.()
      unlisten = null
    }
  }
}

const MOCK_SETTINGS_KEY = 'planna.reminderSettings'

/** Browser-only fallback used by Vite dev and UI tests; real scheduling lives in Rust. */
export class MemoryReminderBridge implements ReminderBridge {
  private readonly handlers = new Set<(event: ReminderEvent) => void>()
  private settings: ReminderSettings

  constructor(initial?: ReminderSettings) {
    this.settings = normalizeReminderSettings(initial ?? loadMockSettings())
  }

  async snapshot(): Promise<ReminderSnapshot> {
    return { settings: this.settings, permission: 'granted', items: [] }
  }

  async updateSettings(settings: ReminderSettings): Promise<ReminderSnapshot> {
    this.settings = normalizeReminderSettings(settings)
    saveMockSettings(this.settings)
    return { settings: this.settings, permission: 'granted', items: [] }
  }

  async snooze(_deliveryKey: string, _minutes: number): Promise<void> {}

  async markRead(_deliveryKey: string): Promise<void> {}

  async requestPermission(): Promise<ReminderPermission> {
    return 'granted'
  }

  async test(): Promise<void> {
    const now = new Date().toISOString()
    const event: ReminderEvent = {
      deliveryKey: `test:${mockId()}`,
      entityType: 'task',
      entityId: '',
      title: '测试提醒',
      body: '提醒功能运行正常，这是一条测试提醒。',
      scheduledFor: now,
      firedAt: now,
      presentation: 'popup'
    }
    queueMicrotask(() => {
      for (const handler of this.handlers) handler(event)
    })
  }

  async onFired(handler: (event: ReminderEvent) => void): Promise<() => void> {
    this.handlers.add(handler)
    return () => {
      this.handlers.delete(handler)
    }
  }
}

function mockId(): string {
  try {
    return crypto.randomUUID()
  } catch {
    return Math.random().toString(36).slice(2)
  }
}

function loadMockSettings(): ReminderSettings | null {
  if (typeof localStorage === 'undefined') return null
  try {
    const raw = localStorage.getItem(MOCK_SETTINGS_KEY)
    return raw ? (JSON.parse(raw) as ReminderSettings) : null
  } catch {
    return null
  }
}

function saveMockSettings(settings: ReminderSettings): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(MOCK_SETTINGS_KEY, JSON.stringify(settings))
  } catch {
    // Preferences stay in memory when storage is unavailable.
  }
}

export function createReminderBridge(): ReminderBridge {
  return isTauriRuntime() ? new TauriReminderBridge() : new MemoryReminderBridge()
}
