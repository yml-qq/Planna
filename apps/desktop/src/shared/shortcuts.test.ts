// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import {
  bindingFromKeyboardEvent,
  canonicalShortcut,
  defaultShortcuts,
  findShortcutConflict,
  formatShortcut,
  matchShortcutAction,
  matchesShortcut,
  normalizeShortcuts,
  SHORTCUT_ACTIONS
} from './shortcuts'

function key(init: KeyboardEventInit): KeyboardEvent {
  return new KeyboardEvent('keydown', init)
}

describe('keyboard shortcuts', () => {
  it('has unique default bindings for every action', () => {
    const defaults = defaultShortcuts()
    const bindings = SHORTCUT_ACTIONS.map((action) => defaults[action.id])
    expect(new Set(bindings).size).toBe(SHORTCUT_ACTIONS.length)
    expect(normalizeShortcuts(null)).toEqual(defaults)
  })

  it('normalizes stored bindings, fallbacks and duplicate conflicts', () => {
    const normalized = normalizeShortcuts({
      commandPalette: 'ctrl+shift+p',
      newTask: '',
      newNote: 'not a shortcut',
      toggleTheme: 'Mod+Shift+P'
    })
    expect(normalized.commandPalette).toBe('Mod+Shift+P')
    expect(normalized.newTask).toBe('')
    expect(normalized.newNote).toBe('Mod+Shift+N')
    expect(normalized.toggleTheme).toBe('Mod+Shift+L')
  })

  it('converts keyboard events into canonical bindings', () => {
    expect(bindingFromKeyboardEvent(key({ key: 'k', code: 'KeyK', ctrlKey: true }))).toBe('Mod+K')
    expect(
      bindingFromKeyboardEvent(key({ key: 'N', code: 'KeyN', metaKey: true, shiftKey: true }))
    ).toBe('Mod+Shift+N')
    expect(bindingFromKeyboardEvent(key({ key: '/', code: 'Slash' }))).toBe('/')
    expect(bindingFromKeyboardEvent(key({ key: '1', code: 'Digit1', ctrlKey: true }))).toBe('Mod+1')
    expect(bindingFromKeyboardEvent(key({ key: 'Shift', code: 'ShiftLeft', shiftKey: true }))).toBeNull()
    expect(bindingFromKeyboardEvent(key({ key: 'Escape', code: 'Escape' }))).toBe('Escape')
  })

  it('matches control or meta for Mod bindings', () => {
    const event = key({ key: 'k', code: 'KeyK', ctrlKey: true })
    expect(matchesShortcut(event, 'Mod+K')).toBe(true)
    expect(matchesShortcut(key({ key: 'k', code: 'KeyK', metaKey: true }), 'Mod+K')).toBe(true)
    expect(matchesShortcut(key({ key: 'k', code: 'KeyK' }), 'Mod+K')).toBe(false)
    expect(matchesShortcut(key({ key: '/', code: 'Slash' }), '/')).toBe(true)
    expect(matchesShortcut(key({ key: 'k', code: 'KeyK', ctrlKey: true }), '')).toBe(false)
  })

  it('formats shortcuts and detects conflicts', () => {
    expect(formatShortcut('Mod+Shift+N')).toBe('Ctrl/Cmd + Shift + N')
    expect(formatShortcut('Escape')).toBe('Esc')
    expect(canonicalShortcut('ctrl + shift + p')).toBe('Mod+Shift+P')
    const bindings = defaultShortcuts()
    const conflict = findShortcutConflict(bindings, 'newTask', 'Mod+K')
    expect(conflict?.id).toBe('commandPalette')
    expect(findShortcutConflict(bindings, 'newTask', 'Mod+N')).toBeNull()
    expect(matchShortcutAction(key({ key: 'k', code: 'KeyK', ctrlKey: true }), bindings)?.id).toBe(
      'commandPalette'
    )
  })
})
