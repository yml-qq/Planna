import type { ModuleVisibility } from './modules'
import { PRIMARY_MODULES, SETTINGS_MODULE, normalizeModule, type ModuleId } from './app/navigation'

export type Theme = 'auto' | 'light' | 'dark'

export function normalizeTheme(raw: string | null): Theme {
  return raw === 'light' || raw === 'dark' || raw === 'auto' ? raw : 'light'
}

export const VIEW_IDS = ['tasks', 'calendar', 'habits', 'focus', 'notes', 'settings'] as const

export type ViewId = ModuleId

export interface NavLink {
  id: ViewId
  label: string
}

export function isViewId(value: string): value is ViewId {
  return (VIEW_IDS as readonly string[]).includes(value)
}

/** Primary modules stay visible. Module visibility no longer hides the rail. */
export function navLinks(_visibility?: ModuleVisibility): NavLink[] {
  return [...PRIMARY_MODULES, SETTINGS_MODULE]
}

export function normalizeView(raw: string | null, _visibility?: ModuleVisibility): ViewId {
  return normalizeModule(raw)
}

export function densityClass(compact: boolean): string {
  return compact ? 'app--compact' : ''
}
