export function tagChipStyle(color: string): Record<string, string> {
  return {
    backgroundColor: `color-mix(in srgb, ${color} 15%, transparent)`,
    color: `color-mix(in srgb, ${color} 72%, var(--text))`,
    borderColor: `color-mix(in srgb, ${color} 22%, transparent)`
  }
}
