import { describe, expect, it } from 'vitest'
import fixture from '../fixtures/habit-time-cases.json'
import { dateInTimeZone, habitScheduledOn, timeInTimeZone } from './habits'
import type { Habit } from './shared/api'

function habitFixture(caseData: (typeof fixture.scheduleCases)[number]): Habit {
  return {
    id: 'fixture-habit',
    title: 'Fixture',
    scheduleType: caseData.scheduleType as Habit['scheduleType'],
    weekdays: caseData.weekdays,
    targetQuantity: 1,
    unit: 'count',
    timeZone: 'UTC',
    pausedAt: null,
    version: 1,
    updatedAt: '',
    icon: '📚',
    goalType: 'once',
    startDate: caseData.startDate,
    durationDays: caseData.durationDays,
    reminderTime: null,
    autoLog: true
  }
}

describe('shared habit time fixture parity', () => {
  it('matches local date and time in each time zone', () => {
    for (const caseData of fixture.timeZoneCases) {
      const now = new Date(caseData.nowUtc)
      expect(dateInTimeZone(caseData.timeZone, now), caseData.name).toBe(caseData.expectedLocalDate)
      expect(timeInTimeZone(caseData.timeZone, now), caseData.name).toBe(caseData.expectedLocalTime)
    }
  })

  it('matches habit schedule rules', () => {
    for (const caseData of fixture.scheduleCases) {
      expect(habitScheduledOn(habitFixture(caseData), caseData.date), caseData.name).toBe(
        caseData.expected
      )
    }
  })
})
