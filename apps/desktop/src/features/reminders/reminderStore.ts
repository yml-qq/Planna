import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { createReminderBridge } from './bridge'
import {
  defaultReminderSettings,
  normalizeReminderSettings,
  type ReminderEvent,
  type ReminderPermission,
  type ReminderSettings
} from './types'

export const useReminderStore = defineStore('reminders', () => {
  const bridge = createReminderBridge()
  const settings = ref<ReminderSettings>(defaultReminderSettings())
  const permission = ref<ReminderPermission>('unknown')
  const queue = ref<ReminderEvent[]>([])
  const ready = ref(false)
  const saving = ref(false)
  const error = ref<string | null>(null)
  let unlisten: (() => void) | null = null
  let initPromise: Promise<void> | null = null
  let initialized = false
  const handled = new Set<string>()

  const current = computed<ReminderEvent | null>(() => queue.value[0] ?? null)

  function enqueue(event: ReminderEvent): void {
    if (event.presentation !== 'popup') return
    if (handled.has(event.deliveryKey)) return
    if (queue.value.some((entry) => entry.deliveryKey === event.deliveryKey)) return
    queue.value = [...queue.value, event]
  }

  function remove(deliveryKey: string): void {
    handled.add(deliveryKey)
    queue.value = queue.value.filter((entry) => entry.deliveryKey !== deliveryKey)
  }

  async function init(): Promise<void> {
    if (initialized) return
    if (initPromise) return initPromise
    initPromise = (async () => {
      try {
        // Subscribe before taking the snapshot so a reminder firing during startup is not lost;
        // duplicates between the event stream and the snapshot are filtered by deliveryKey.
        unlisten?.()
        unlisten = await bridge.onFired(enqueue)
        const snapshot = await bridge.snapshot()
        settings.value = normalizeReminderSettings(snapshot.settings)
        permission.value = snapshot.permission
        for (const item of snapshot.items) enqueue({ ...item, presentation: 'popup' })
        initialized = true
      } catch {
        error.value = 'REMINDER_LOAD_FAILED'
      } finally {
        ready.value = true
        initPromise = null
      }
    })()
    return initPromise
  }

  function dispose(): void {
    unlisten?.()
    unlisten = null
    initialized = false
  }

  async function updateSettings(next: ReminderSettings): Promise<boolean> {
    saving.value = true
    error.value = null
    try {
      const snapshot = await bridge.updateSettings(normalizeReminderSettings(next))
      settings.value = normalizeReminderSettings(snapshot.settings)
      permission.value = snapshot.permission
      return true
    } catch {
      error.value = 'REMINDER_SAVE_FAILED'
      return false
    } finally {
      saving.value = false
    }
  }

  async function snooze(deliveryKey: string, minutes: number): Promise<boolean> {
    error.value = null
    try {
      await bridge.snooze(deliveryKey, minutes)
      remove(deliveryKey)
      return true
    } catch {
      error.value = 'REMINDER_SNOOZE_FAILED'
      return false
    }
  }

  async function dismiss(deliveryKey: string): Promise<void> {
    remove(deliveryKey)
    if (deliveryKey.startsWith('test:')) return
    try {
      await bridge.markRead(deliveryKey)
    } catch {
      // Closing the popup must still work if the shell is unavailable.
    }
  }

  async function requestPermission(): Promise<void> {
    try {
      permission.value = await bridge.requestPermission()
    } catch {
      permission.value = 'unknown'
    }
  }

  async function test(): Promise<void> {
    error.value = null
    try {
      await bridge.test()
    } catch {
      error.value = 'REMINDER_TEST_FAILED'
    }
  }

  return {
    settings,
    permission,
    queue,
    current,
    ready,
    saving,
    error,
    init,
    dispose,
    updateSettings,
    snooze,
    dismiss,
    requestPermission,
    test
  }
})
