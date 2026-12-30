import { describe, expect, it } from 'vitest'
import { normalizePalette, THEME_PALETTES } from './palettes'

describe('theme palettes', () => {
  it('normalizes stored palette ids', () => {
    expect(normalizePalette('red')).toBe('red')
    expect(normalizePalette('zinc')).toBe('default')
    expect(normalizePalette(null)).toBe('default')
  })

  it('ships the legacy default plus the twelve shadcn-vue color families', () => {
    expect(THEME_PALETTES.map((palette) => palette.id)).toEqual([
      'default',
      'slate',
      'red',
      'orange',
      'amber',
      'lime',
      'green',
      'teal',
      'sky',
      'blue',
      'indigo',
      'purple',
      'pink'
    ])
  })

  it('keeps the original red light/dark accents in the default theme', () => {
    const preset = THEME_PALETTES.find((palette) => palette.id === 'default')
    expect(preset?.legacy).toBe(true)
    expect(preset?.light.primary).toBe('#d63b3f')
    expect(preset?.dark.primary).toBe('#ff6363')
  })

  it('maps each family to its 600/400 accent', () => {
    const red = THEME_PALETTES.find((palette) => palette.id === 'red')
    expect(red?.light.primary).toBe('#dc2626')
    expect(red?.dark.primary).toBe('#f87171')
    expect(red?.light.accent).toBe('#fee2e2')
    expect(red?.light.background).toBe('#fef2f2')
    expect(red?.dark.background).toBe('#450a0a')
  })
})
