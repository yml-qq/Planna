export type ReminderEntityType = 'task' | 'step' | 'habit'

export type ReminderPermission = 'granted' | 'denied' | 'unknown'

export interface ReminderItem {
  deliveryKey: string
  entityType: ReminderEntityType
  entityId: string
  parentId?: string | null
  title: string
  body: string
  scheduledFor: string
  firedAt?: string | null
}

export interface ReminderEvent extends ReminderItem {
  presentation: 'popup' | 'notification'
}

export interface QuietHours {
  enabled: boolean
  start: string
  end: string
  mode: 'delay' | 'skip'
}

export interface ReminderSettings {
  systemNotifications: boolean
  soundEnabled: boolean
  quietHours: QuietHours
  catchUpWindowMinutes: number
  snoozePresets: number[]
}

export interface ReminderSnapshot {
  settings: ReminderSettings
  permission: ReminderPermission
  items: ReminderItem[]
}

export function defaultReminderSettings(): ReminderSettings {
  return {
    systemNotifications: true,
    soundEnabled: true,
    quietHours: { enabled: false, start: '22:00', end: '07:00', mode: 'delay' },
    catchUpWindowMinutes: 1440,
    snoozePresets: [10, 30, 60]
  }
}

export function normalizeReminderSettings(
  raw: Partial<ReminderSettings> | null | undefined
): ReminderSettings {
  const defaults = defaultReminderSettings()
  if (!raw) return defaults
  const quiet = raw.quietHours
  return {
    systemNotifications:
      typeof raw.systemNotifications === 'boolean'
        ? raw.systemNotifications
        : defaults.systemNotifications,
    soundEnabled:
      typeof raw.soundEnabled === 'boolean' ? raw.soundEnabled : defaults.soundEnabled,
    quietHours: {
      enabled: typeof quiet?.enabled === 'boolean' ? quiet.enabled : defaults.quietHours.enabled,
      start: quiet?.start || defaults.quietHours.start,
      end: quiet?.end || defaults.quietHours.end,
      mode: quiet?.mode === 'skip' ? 'skip' : 'delay'
    },
    catchUpWindowMinutes:
      typeof raw.catchUpWindowMinutes === 'number' && Number.isFinite(raw.catchUpWindowMinutes)
        ? raw.catchUpWindowMinutes
        : defaults.catchUpWindowMinutes,
    snoozePresets:
      Array.isArray(raw.snoozePresets) && raw.snoozePresets.length > 0
        ? raw.snoozePresets.filter((value) => Number.isInteger(value) && value > 0 && value <= 1440)
        : defaults.snoozePresets
  }
}
