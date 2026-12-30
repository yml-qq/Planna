export type ShortcutActionId =
  | 'commandPalette'
  | 'closeOverlay'
  | 'newTask'
  | 'newNote'
  | 'toggleTheme'
  | 'toggleSidebar'
  | 'goTasks'
  | 'goCalendar'
  | 'goHabits'
  | 'goFocus'
  | 'goNotes'
  | 'goSettings'
  | 'noteSave'
  | 'noteToggleMode'

export type ShortcutGroup = '全局' | '导航' | '轻笔记'

export interface ShortcutActionDefinition {
  id: ShortcutActionId
  label: string
  description: string
  group: ShortcutGroup
  defaultBinding: string
}

export type ShortcutBindings = Record<ShortcutActionId, string>

export const SHORTCUT_ACTIONS: readonly ShortcutActionDefinition[] = [
  {
    id: 'commandPalette',
    label: '打开命令面板',
    description: '搜索或跳转到任意模块和视图。',
    group: '全局',
    defaultBinding: 'Mod+K'
  },
  {
    id: 'newTask',
    label: '新建任务',
    description: '打开快捷添加并聚焦任务标题。',
    group: '全局',
    defaultBinding: 'Mod+N'
  },
  {
    id: 'newNote',
    label: '新建笔记',
    description: '前往轻笔记并新建一篇笔记。',
    group: '全局',
    defaultBinding: 'Mod+Shift+N'
  },
  {
    id: 'toggleTheme',
    label: '切换浅色 / 深色主题',
    description: '在当前主题与相反的浅色或深色之间切换。',
    group: '全局',
    defaultBinding: 'Mod+Shift+L'
  },
  {
    id: 'toggleSidebar',
    label: '切换模块侧栏',
    description: '在任务清单等带侧栏的模块中展开或收起侧栏。',
    group: '全局',
    defaultBinding: 'Mod+Shift+B'
  },
  {
    id: 'closeOverlay',
    label: '关闭弹窗或详情',
    description: '关闭命令面板、快捷添加或当前任务详情。',
    group: '全局',
    defaultBinding: 'Escape'
  },
  {
    id: 'goTasks',
    label: '前往任务清单',
    description: '跳转到任务清单模块。',
    group: '导航',
    defaultBinding: 'Mod+1'
  },
  {
    id: 'goCalendar',
    label: '前往日历',
    description: '跳转到日历模块。',
    group: '导航',
    defaultBinding: 'Mod+2'
  },
  {
    id: 'goHabits',
    label: '前往习惯打卡',
    description: '跳转到习惯打卡模块。',
    group: '导航',
    defaultBinding: 'Mod+3'
  },
  {
    id: 'goFocus',
    label: '前往专注计时',
    description: '跳转到专注计时模块。',
    group: '导航',
    defaultBinding: 'Mod+4'
  },
  {
    id: 'goNotes',
    label: '前往轻笔记',
    description: '跳转到轻笔记模块。',
    group: '导航',
    defaultBinding: 'Mod+5'
  },
  {
    id: 'goSettings',
    label: '前往设置',
    description: '跳转到设置模块。',
    group: '导航',
    defaultBinding: 'Mod+6'
  },
  {
    id: 'noteSave',
    label: '保存笔记',
    description: '立即保存当前笔记（轻笔记编辑器内生效）。',
    group: '轻笔记',
    defaultBinding: 'Mod+S'
  },
  {
    id: 'noteToggleMode',
    label: '切换编辑 / 源码模式',
    description: '在所见即所得与 Markdown 源码模式间切换（轻笔记编辑器内生效）。',
    group: '轻笔记',
    defaultBinding: 'Mod+/'
  }
]

export const SHORTCUT_GROUP_LABELS: Record<ShortcutGroup, { title: string; description: string }> = {
  全局: {
    title: '全局快捷键',
    description: '在应用任意页面生效；在输入框内使用时，没有修饰键的快捷键不会触发。'
  },
  导航: {
    title: '模块导航',
    description: '快速切换到对应模块。'
  },
  轻笔记: {
    title: '轻笔记编辑器',
    description: '在轻笔记的标题或正文编辑区域内生效。'
  }
}

const NAMED_KEYS = new Set([
  'Space',
  'Enter',
  'Tab',
  'Backspace',
  'Delete',
  'Escape',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Home',
  'End',
  'PageUp',
  'PageDown',
  'Insert'
])

const KEY_ALIASES: Record<string, string> = {
  ESC: 'Escape',
  SPACE: 'Space',
  SPACEBAR: 'Space',
  RETURN: 'Enter',
  DEL: 'Delete',
  UP: 'ArrowUp',
  DOWN: 'ArrowDown',
  LEFT: 'ArrowLeft',
  RIGHT: 'ArrowRight'
}

const PUNCTUATION_KEYS = '/\\=-,.;\'[]`'

function normalizeKeyToken(raw: string): string | null {
  if (raw === ' ') return 'Space'
  if (raw.length === 3 && raw.toUpperCase() === 'ESC') return 'Escape'
  const upper = raw.toUpperCase()
  if (NAMED_KEYS.has(raw)) return raw
  for (const named of NAMED_KEYS) {
    if (named.toUpperCase() === upper) return named
  }
  if (KEY_ALIASES[upper]) return KEY_ALIASES[upper]
  if (/^F([1-9]|1[0-2])$/.test(upper)) return upper
  if (/^[A-Z]$/.test(upper)) return upper
  if (/^[0-9]$/.test(raw)) return raw
  if (raw.length === 1 && PUNCTUATION_KEYS.includes(raw)) return raw
  return null
}

export interface ParsedShortcut {
  mod: boolean
  alt: boolean
  shift: boolean
  key: string
}

export function parseShortcut(binding: string): ParsedShortcut | null {
  const trimmed = binding.trim()
  if (trimmed.length === 0) return null
  const parts = trimmed.split('+').map((part) => part.trim())
  const keyPart = parts.pop()
  if (!keyPart) return null
  const key = normalizeKeyToken(keyPart)
  if (!key) return null
  let mod = false
  let alt = false
  let shift = false
  for (const part of parts) {
    const token = part.toLowerCase()
    if (['mod', 'ctrl', 'cmd', 'meta', 'control', 'command'].includes(token)) mod = true
    else if (token === 'alt' || token === 'option') alt = true
    else if (token === 'shift') shift = true
    else return null
  }
  return { mod, alt, shift, key }
}

export function canonicalShortcut(binding: string): string | null {
  const parsed = parseShortcut(binding)
  if (!parsed) return null
  const parts: string[] = []
  if (parsed.mod) parts.push('Mod')
  if (parsed.alt) parts.push('Alt')
  if (parsed.shift) parts.push('Shift')
  parts.push(parsed.key)
  return parts.join('+')
}

export function shortcutTokens(binding: string): string[] {
  const parsed = parseShortcut(binding)
  if (!parsed) return []
  const tokens: string[] = []
  if (parsed.mod) tokens.push('Ctrl/Cmd')
  if (parsed.alt) tokens.push('Alt')
  if (parsed.shift) tokens.push('Shift')
  tokens.push(parsed.key === 'Escape' ? 'Esc' : parsed.key)
  return tokens
}

export function formatShortcut(binding: string): string {
  return shortcutTokens(binding).join(' + ')
}

function canonicalKeyFromEvent(event: KeyboardEvent): string | null {
  if (['Control', 'Shift', 'Alt', 'Meta', 'OS'].includes(event.key)) return null
  const code = event.code ?? ''
  if (/^Key[A-Z]$/.test(code)) return code.slice(3)
  if (/^Digit[0-9]$/.test(code)) return code.slice(5)
  if (/^F([1-9]|1[0-2])$/.test(code)) return code
  const codeMap: Record<string, string> = {
    Slash: '/',
    Backslash: '\\',
    Equal: '=',
    Minus: '-',
    Comma: ',',
    Period: '.',
    Semicolon: ';',
    Quote: "'",
    BracketLeft: '[',
    BracketRight: ']',
    Backquote: '`',
    Space: 'Space',
    Enter: 'Enter',
    NumpadEnter: 'Enter',
    Escape: 'Escape',
    Tab: 'Tab',
    Backspace: 'Backspace',
    Delete: 'Delete',
    ArrowUp: 'ArrowUp',
    ArrowDown: 'ArrowDown',
    ArrowLeft: 'ArrowLeft',
    ArrowRight: 'ArrowRight',
    Home: 'Home',
    End: 'End',
    PageUp: 'PageUp',
    PageDown: 'PageDown',
    Insert: 'Insert'
  }
  if (codeMap[code]) return codeMap[code]
  return normalizeKeyToken(event.key)
}

export function bindingFromKeyboardEvent(event: KeyboardEvent): string | null {
  const key = canonicalKeyFromEvent(event)
  if (!key) return null
  const parts: string[] = []
  if (event.ctrlKey || event.metaKey) parts.push('Mod')
  if (event.altKey) parts.push('Alt')
  if (event.shiftKey) parts.push('Shift')
  parts.push(key)
  return parts.join('+')
}

export function matchesShortcut(event: KeyboardEvent, binding: string | undefined): boolean {
  if (!binding) return false
  const parsed = parseShortcut(binding)
  if (!parsed) return false
  const mod = event.ctrlKey || event.metaKey
  if (mod !== parsed.mod || event.altKey !== parsed.alt || event.shiftKey !== parsed.shift) {
    return false
  }
  return canonicalKeyFromEvent(event) === parsed.key
}

export function shortcutUsesModifier(binding: string | undefined): boolean {
  const parsed = binding ? parseShortcut(binding) : null
  return Boolean(parsed && parsed.mod)
}

export function defaultShortcuts(): ShortcutBindings {
  return Object.fromEntries(
    SHORTCUT_ACTIONS.map((action) => [action.id, action.defaultBinding])
  ) as ShortcutBindings
}

export function normalizeShortcuts(raw: unknown): ShortcutBindings {
  const source =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {}
  const used = new Set<string>()
  const result = {} as ShortcutBindings
  for (const action of SHORTCUT_ACTIONS) {
    const value = source[action.id]
    let binding: string | null = null
    if (value === '') {
      binding = ''
    } else if (value === undefined) {
      binding = canonicalShortcut(action.defaultBinding)
    } else if (typeof value === 'string') {
      binding = canonicalShortcut(value)
    }
    if (binding === null || (binding !== '' && used.has(binding))) {
      binding = canonicalShortcut(action.defaultBinding)
      if (binding !== null && used.has(binding)) binding = ''
    }
    if (binding === null) binding = ''
    if (binding !== '') used.add(binding)
    result[action.id] = binding
  }
  return result
}

export function findShortcutConflict(
  bindings: ShortcutBindings,
  actionId: ShortcutActionId,
  binding: string
): ShortcutActionDefinition | null {
  const canonical = canonicalShortcut(binding)
  if (!canonical) return null
  return (
    SHORTCUT_ACTIONS.find(
      (action) => action.id !== actionId && bindings[action.id] === canonical
    ) ?? null
  )
}

export function matchShortcutAction(
  event: KeyboardEvent,
  bindings: ShortcutBindings,
  actions: readonly ShortcutActionDefinition[] = SHORTCUT_ACTIONS
): ShortcutActionDefinition | null {
  for (const action of actions) {
    if (matchesShortcut(event, bindings[action.id])) return action
  }
  return null
}
