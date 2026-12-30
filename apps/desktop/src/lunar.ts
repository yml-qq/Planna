const lunarMonthFormatter = new Intl.DateTimeFormat('zh-CN-u-ca-chinese', {
  month: 'long'
})
const lunarDayFormatter = new Intl.DateTimeFormat('zh-CN-u-ca-chinese', {
  day: 'numeric'
})
const cache = new Map<string, string>()

const DIGITS = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九']

function chineseDay(day: number): string {
  if (day === 10) return '初十'
  if (day === 20) return '二十'
  if (day === 30) return '三十'
  if (day < 10) return `初${DIGITS[day] ?? ''}`
  if (day < 20) return `十${DIGITS[day - 10] ?? ''}`
  return `廿${DIGITS[day - 20] ?? ''}`
}

function lunarParts(isoDate: string): { month: string; day: number } | null {
  const [year, month, day] = isoDate.split('-').map((part) => Number(part))
  if (!year || !month || !day) return null
  try {
    const date = new Date(year, month - 1, day, 12)
    const lunarMonth = lunarMonthFormatter.format(date)
    const lunarDay = lunarDayFormatter.format(date)
    const match = lunarDay.match(/\d+/)
    if (!match) return null
    return { month: lunarMonth, day: Number(match[0]) }
  } catch {
    return null
  }
}

/** Short lunar label for a calendar cell: month name on the 1st, otherwise the lunar day. */
export function lunarShort(isoDate: string): string {
  const cached = cache.get(isoDate)
  if (cached !== undefined) return cached
  const parts = lunarParts(isoDate)
  const label = parts === null ? '' : parts.day === 1 ? parts.month : chineseDay(parts.day)
  cache.set(isoDate, label)
  return label
}

/** Full lunar month + day, used for tooltips. */
export function lunarFull(isoDate: string): string {
  const parts = lunarParts(isoDate)
  if (parts === null) return ''
  return `${parts.month}${chineseDay(parts.day)}`
}
