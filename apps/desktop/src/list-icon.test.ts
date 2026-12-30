import { Briefcase, Hash } from '@lucide/vue'
import { describe, expect, it } from 'vitest'
import {
  LIST_ICON_OPTIONS,
  isListIconName,
  listIconComponent
} from './shared/lib/list-icon'

describe('list icons', () => {
  it('maps known names and falls back to #', () => {
    expect(listIconComponent('briefcase')).toBe(Briefcase)
    expect(listIconComponent(null)).toBe(Hash)
    expect(listIconComponent('unknown-icon')).toBe(Hash)
  })

  it('validates registry names', () => {
    expect(isListIconName('briefcase')).toBe(true)
    expect(isListIconName('not valid!')).toBe(false)
    expect(LIST_ICON_OPTIONS.length).toBeGreaterThan(0)
  })
})
