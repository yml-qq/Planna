const LIST_COLORS = ['#3b82f6', '#8b5cf6', '#10b981', '#f59e0b', '#ec4899']

/** Stable decorative color for a task list; shared by the sidebar and task rows. */
export function listColor(id: string): string {
  let hash = 0
  for (let index = 0; index < id.length; index += 1) {
    hash = (hash * 31 + id.charCodeAt(index)) >>> 0
  }
  return LIST_COLORS[hash % LIST_COLORS.length] ?? '#3b82f6'
}