import {
  CalendarCheck,
  CalendarDays,
  CalendarRange,
  CalendarX,
  Flag,
  Hash,
  Inbox,
  Keyboard,
  ListChecks,
  NotebookPen,
  Palette,
  Repeat,
  Settings,
  Timer
} from '@lucide/vue'
import type { Component } from 'vue'
import type { ModuleId } from './navigation'

export const MODULE_ICONS: Record<ModuleId, Component> = {
  tasks: ListChecks,
  calendar: CalendarDays,
  habits: Repeat,
  focus: Timer,
  notes: NotebookPen,
  settings: Settings
}

/** Menu entries reuse the module rail icon language within the current module. */
export function menuIcon(module: ModuleId, id: string): Component {
  if (module === 'tasks') {
    if (id.startsWith('list:')) return Hash
    switch (id) {
      case 'inbox':
        return Inbox
      case 'today':
        return CalendarCheck
      case 'next7':
        return CalendarRange
      case 'all':
        return ListChecks
      case 'high':
        return Flag
      case 'unscheduled':
        return CalendarX
      default:
        return ListChecks
    }
  }
  switch (module) {
    case 'calendar':
      return CalendarRange
    case 'habits':
      return id === 'today' ? CalendarCheck : Repeat
    case 'focus':
      return Timer
    case 'notes':
      return NotebookPen
    case 'settings':
      if (id === 'appearance') return Palette
      if (id === 'shortcuts') return Keyboard
      return Settings
    default:
      return ListChecks
  }
}