import { describe, expect, it } from 'vitest'
import { filterCommands, nextCommandIndex, type CommandEntry } from './command'

const items: CommandEntry[] = [
  { id: 'tasks', label: '任务清单', hint: '跳转', run: () => {} },
  { id: 'today', label: '今天', hint: '工作台', run: () => {} }
]

describe('command palette filtering', () => {
  it('returns every command when the query is blank', () => {
    expect(filterCommands(items, '  ').map((item) => item.id)).toEqual(['tasks', 'today'])
  })

  it('matches the label or the hint', () => {
    expect(filterCommands(items, '工作').map((item) => item.id)).toEqual(['today'])
    expect(filterCommands(items, '任务').map((item) => item.id)).toEqual(['tasks'])
  })

  it('wraps the highlight index', () => {
    expect(nextCommandIndex(0, 3, -1)).toBe(2)
    expect(nextCommandIndex(2, 3, 1)).toBe(0)
    expect(nextCommandIndex(4, 0, 1)).toBe(0)
  })
})
