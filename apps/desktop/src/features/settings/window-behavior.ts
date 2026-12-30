export type CloseBehavior = 'tray' | 'quit' | 'ask'

export type CloseChoice = 'hide' | 'quit' | 'cancel'

export interface WindowSettings {
  closeBehavior: CloseBehavior
  autoStart: boolean
  autoStartHidden: boolean
}

export function defaultWindowSettings(): WindowSettings {
  return { closeBehavior: 'tray', autoStart: false, autoStartHidden: true }
}

function normalizeCloseBehavior(raw: unknown): CloseBehavior {
  return raw === 'quit' || raw === 'ask' || raw === 'tray' ? raw : 'tray'
}

export function normalizeWindowSettings(raw: unknown): WindowSettings {
  const defaults = defaultWindowSettings()
  if (!raw || typeof raw !== 'object') return defaults
  const value = raw as Partial<WindowSettings>
  return {
    closeBehavior: normalizeCloseBehavior(value.closeBehavior),
    autoStart: typeof value.autoStart === 'boolean' ? value.autoStart : defaults.autoStart,
    autoStartHidden:
      typeof value.autoStartHidden === 'boolean'
        ? value.autoStartHidden
        : defaults.autoStartHidden
  }
}

export interface WindowBehaviorBridge {
  get(): Promise<WindowSettings>
  update(settings: WindowSettings): Promise<WindowSettings>
  resolveClose(choice: CloseChoice): Promise<void>
  onCloseRequested(handler: () => void): Promise<() => void>
  onQuickAdd(handler: () => void): Promise<() => void>
}

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

class TauriWindowBehaviorBridge implements WindowBehaviorBridge {
  private async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
    const module = await import('@tauri-apps/api/core')
    return module.invoke<T>(command, args)
  }

  async get(): Promise<WindowSettings> {
    return normalizeWindowSettings(await this.invoke('window_settings_get'))
  }

  async update(settings: WindowSettings): Promise<WindowSettings> {
    return normalizeWindowSettings(
      await this.invoke('window_settings_update', {
        settings: normalizeWindowSettings(settings)
      })
    )
  }

  async resolveClose(choice: CloseChoice): Promise<void> {
    await this.invoke<void>('window_close_choice', { action: choice })
  }

  async onCloseRequested(handler: () => void): Promise<() => void> {
    return this.listen('window://close-requested', handler)
  }

  async onQuickAdd(handler: () => void): Promise<() => void> {
    return this.listen('tray://quick-add', handler)
  }

  private async listen(event: string, handler: () => void): Promise<() => void> {
    const module = await import('@tauri-apps/api/event')
    return module.listen(event, () => handler())
  }
}

const STORAGE_KEY = 'planna.windowSettings'

function loadMockSettings(): Partial<WindowSettings> | null {
  if (typeof localStorage === 'undefined') return null
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? (JSON.parse(raw) as Partial<WindowSettings>) : null
  } catch {
    return null
  }
}

function saveMockSettings(settings: WindowSettings): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
  } catch {
    // Preferences stay in memory when storage is unavailable.
  }
}

/** Browser-only fallback used by Vite dev and UI tests; real behavior lives in Rust. */
export class MemoryWindowBehaviorBridge implements WindowBehaviorBridge {
  private settings: WindowSettings

  constructor(initial?: Partial<WindowSettings> | null) {
    this.settings = normalizeWindowSettings(initial ?? loadMockSettings())
  }

  async get(): Promise<WindowSettings> {
    return { ...this.settings }
  }

  async update(settings: WindowSettings): Promise<WindowSettings> {
    this.settings = normalizeWindowSettings(settings)
    saveMockSettings(this.settings)
    return { ...this.settings }
  }

  async resolveClose(_choice: CloseChoice): Promise<void> {}

  async onCloseRequested(_handler: () => void): Promise<() => void> {
    return () => {}
  }

  async onQuickAdd(_handler: () => void): Promise<() => void> {
    return () => {}
  }
}

export function createWindowBehaviorBridge(): WindowBehaviorBridge {
  return isTauriRuntime()
    ? new TauriWindowBehaviorBridge()
    : new MemoryWindowBehaviorBridge()
}
