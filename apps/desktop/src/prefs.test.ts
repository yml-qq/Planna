import { describe, expect, it } from 'vitest'
import { densityClass, navLinks, normalizeTheme, normalizeView } from './prefs'

const allVisible = { habits: true, focus: true, goals: true, notes: true, calendar: true }
const noneVisible = { habits: false, focus: false, goals: false, notes: false, calendar: false }

describe('preferences', () => {
  it('normalizes theme values and falls back to light', () => {
    expect(normalizeTheme('dark')).toBe('dark')
    expect(normalizeTheme('light')).toBe('light')
    expect(normalizeTheme('auto')).toBe('auto')
    expect(normalizeTheme(null)).toBe('light')
    expect(normalizeTheme('sepia')).toBe('light')
  })

  it('builds the five modules and keeps settings at the end', () => {
    expect(navLinks(allVisible).map((link) => link.label)).toEqual([
      '任务清单',
      '日历',
      '习惯打卡',
      '专注计时',
      '轻笔记',
      '设置'
    ])
    expect(navLinks(noneVisible).map((link) => link.id)).toEqual(navLinks(allVisible).map((link) => link.id))
  })

  it('keeps a known module and falls back when the stored view is gone', () => {
    expect(normalizeView('focus', allVisible)).toBe('focus')
    expect(normalizeView('goals', noneVisible)).toBe('tasks')
    expect(normalizeView('sepia', allVisible)).toBe('tasks')
    expect(normalizeView(null, allVisible)).toBe('tasks')
  })

  it('maps density to a root class', () => {
    expect(densityClass(true)).toBe('app--compact')
    expect(densityClass(false)).toBe('')
  })
})
