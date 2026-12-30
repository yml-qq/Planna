export const MOOD_EMOJIS: Record<number, string> = {
  1: '😭',
  2: '😞',
  3: '😐',
  4: '🙂',
  5: '😍'
}

export function moodEmoji(mood: number | null | undefined): string {
  if (!mood) return ''
  return MOOD_EMOJIS[mood] ?? ''
}

export function monthDayLabel(date: string): string {
  const [, month, day] = date.split('-').map((part) => Number(part))
  if (!month || !day) return date
  return `${month}月${day}日`
}

export const HABIT_ICON_BACKGROUND = 'linear-gradient(135deg, #fef3c7, #bbf7d0)'