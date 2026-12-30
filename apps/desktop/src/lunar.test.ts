import { describe, expect, it } from 'vitest'
import { lunarFull, lunarShort } from './lunar'

describe('lunar calendar labels', () => {
  it('shows the lunar month on the first day and the day name otherwise', () => {
    expect(lunarShort('2026-12-09')).toBe('十一月')
    expect(lunarShort('2026-12-10')).toBe('初二')
    expect(lunarShort('2026-12-21')).toBe('十三')
    expect(lunarShort('2026-12-31')).toBe('廿三')
    expect(lunarShort('2027-01-01')).toBe('廿四')
    expect(lunarShort('2027-02-06')).toBe('三十')
    expect(lunarShort('2025-07-25')).toBe('闰六月')
  })

  it('keeps a full lunar date and tolerates invalid input', () => {
    expect(lunarFull('2026-12-21')).toBe('十一月十三')
    expect(lunarShort('')).toBe('')
    expect(lunarFull('not-a-date')).toBe('')
  })
})
