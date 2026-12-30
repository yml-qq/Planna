import type { TaskList } from '../api'

export const MODULE_IDS = ['tasks', 'calendar', 'habits', 'focus', 'notes', 'settings'] as const

export type ModuleId = (typeof MODULE_IDS)[number]

export interface ModuleItem {
  id: ModuleId
  label: string
}

export const PRIMARY_MODULES: readonly ModuleItem[] = [
  { id: 'tasks', label: '任务清单' },
  { id: 'calendar', label: '日历' },
  { id: 'habits', label: '习惯打卡' },
  { id: 'focus', label: '专注计时' },
  { id: 'notes', label: '轻笔记' }
]

export const SETTINGS_MODULE: ModuleItem = { id: 'settings', label: '设置' }

export interface MenuEntry {
  id: string
  label: string
  group: string
}

export function isModuleId(value: string): value is ModuleId {
  return (MODULE_IDS as readonly string[]).includes(value)
}

export function normalizeModule(raw: string | null | undefined): ModuleId {
  if (raw && isModuleId(raw)) return raw
  return 'tasks'
}

export function staticMenu(module: ModuleId): MenuEntry[] {
  switch (module) {
    case 'calendar':
      return [{ id: 'month', label: '月历', group: '功能' }]
    case 'habits':
      return [
        { id: 'today', label: '今日打卡', group: '功能' },
        { id: 'all', label: '习惯列表', group: '功能' }
      ]
    case 'focus':
      return [{ id: 'timer', label: '计时', group: '功能' }]
    case 'notes':
      return [{ id: 'all', label: '全部笔记', group: '功能' }]
    case 'settings':
      return [
        { id: 'sync', label: '账号与同步', group: '设置' },
        { id: 'appearance', label: '个性化', group: '设置' },
        { id: 'shortcuts', label: '快捷键', group: '设置' }
      ]
    default:
      return []
  }
}

export const TASK_WORKBENCH: readonly MenuEntry[] = [
  { id: 'inbox', label: '收集箱', group: '工作台' },
  { id: 'today', label: '今天', group: '工作台' },
  { id: 'next7', label: '最近 7 天', group: '工作台' },
  { id: 'all', label: '全部任务', group: '工作台' }
]

export const TASK_SMART_VIEWS: readonly MenuEntry[] = [
  { id: 'high', label: '高优先级', group: '智能视图' },
  { id: 'unscheduled', label: '未安排', group: '智能视图' }
]

export function taskMenu(lists: readonly TaskList[]): MenuEntry[] {
  const custom = lists.filter((list) => list.id !== 'list-inbox')
  return [
    ...TASK_WORKBENCH,
    ...custom.map((list) => ({ id: `list:${list.id}`, label: list.name, group: '项目清单' })),
    ...TASK_SMART_VIEWS
  ]
}

export function defaultPage(module: ModuleId): string {
  if (module === 'tasks') return 'today'
  return staticMenu(module)[0]?.id ?? 'main'
}

export interface MenuGroup {
  label: string
  items: MenuEntry[]
}

export function groupMenu(entries: readonly MenuEntry[]): MenuGroup[] {
  const groups: MenuGroup[] = []
  for (const entry of entries) {
    const current = groups.at(-1)
    if (current?.label === entry.group) current.items.push(entry)
    else groups.push({ label: entry.group, items: [entry] })
  }
  return groups
}

