import type { Component } from 'vue'

export interface CommandEntry {
  id: string
  label: string
  hint: string
  group?: string
  icon?: Component
  run: () => void
}

export function filterCommands(items: readonly CommandEntry[], query: string): CommandEntry[] {
  const needle = query.trim().toLowerCase()
  if (!needle) return [...items]
  return items.filter(
    (item) => item.label.toLowerCase().includes(needle) || item.hint.toLowerCase().includes(needle)
  )
}

export function nextCommandIndex(current: number, count: number, delta: number): number {
  if (count <= 0) return 0
  return (current + delta + count) % count
}