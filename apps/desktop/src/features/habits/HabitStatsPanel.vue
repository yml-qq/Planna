<script setup lang="ts">
import {
  CalendarCheck,
  Check,
  ChevronLeft,
  ChevronRight,
  ChartColumn,
  ChartColumnBig,
  Ellipsis,
  Flame,
  Gauge,
  Zap
} from '@lucide/vue'
import { computed, ref, watch } from 'vue'
import { CALENDAR_WEEKDAY_LABELS, monthGrid, shiftMonth } from '../../calendar-month'
import {
  habitDayState,
  habitScheduledOn,
  habitStats,
  isLogDone,
  logProgress
} from '../../habits'
import type { Habit, HabitLog } from '../../shared/api'
import { cn } from '../../shared/lib/cn'
import { HABIT_ICON_BACKGROUND, monthDayLabel, moodEmoji } from './display'

const props = defineProps<{
  habit: Habit
  logs: HabitLog[]
  today: string
}>()

const emit = defineEmits<{
  menu: [event: MouseEvent]
  'toggle-day': [date: string]
  'open-log': [log: HabitLog]
}>()

const CARD_META = [
  { key: 'monthDoneDays', label: '月打卡', unit: '天', icon: CalendarCheck, color: '#16a34a', tint: 'rgba(34,197,94,0.15)' },
  { key: 'totalDoneDays', label: '总打卡', unit: '天', icon: Zap, color: '#2563eb', tint: 'rgba(59,130,246,0.15)' },
  { key: 'monthCompletionRate', label: '月完成率', unit: '%', icon: Gauge, color: '#ea580c', tint: 'rgba(249,115,22,0.15)' },
  { key: 'currentStreak', label: '当前连续', unit: '天', icon: Flame, color: '#dc2626', tint: 'rgba(239,68,68,0.15)' },
  { key: 'monthQuantity', label: '月完成量', unit: '次', icon: ChartColumn, color: '#7c3aed', tint: 'rgba(139,92,246,0.15)' },
  { key: 'totalQuantity', label: '总完成量', unit: '次', icon: ChartColumnBig, color: '#4f46e5', tint: 'rgba(99,102,241,0.15)' }
] as const

function todayCursor(): { year: number; month: number } {
  return { year: Number(props.today.slice(0, 4)), month: Number(props.today.slice(5, 7)) }
}

const cursor = ref(todayCursor())
watch(
  () => [props.habit.id, props.today],
  () => {
    cursor.value = todayCursor()
  }
)

const days = computed(() => monthGrid(cursor.value.year, cursor.value.month, props.today))
const monthKey = computed(
  () => `${cursor.value.year}-${String(cursor.value.month).padStart(2, '0')}`
)
const monthLogs = computed(() =>
  props.logs
    .filter((log) => log.logDate.startsWith(monthKey.value) && isLogDone(props.habit, log))
    .sort((left, right) => right.logDate.localeCompare(left.logDate))
)
const stats = computed(() => habitStats(props.habit, props.logs, props.today))
const cards = computed(() =>
  CARD_META.map((card) => ({ ...card, value: stats.value[card.key] }))
)
const monthTitle = computed(() => `${cursor.value.year}年${cursor.value.month}月`)

function shift(delta: number): void {
  cursor.value = shiftMonth(cursor.value.year, cursor.value.month, delta)
}

function goToday(): void {
  cursor.value = todayCursor()
}

function stateFor(date: string) {
  return habitDayState(props.habit, props.logs, date, props.today)
}

function canToggle(date: string, inMonth: boolean): boolean {
  return inMonth && date <= props.today && habitScheduledOn(props.habit, date)
}

function dayTitle(day: { date: string; inMonth: boolean }): string {
  if (!day.inMonth) return monthDayLabel(day.date)
  const state = stateFor(day.date)
  const label = monthDayLabel(day.date)
  switch (state) {
    case 'done':
      return `${label} · 已打卡（点击取消）`
    case 'partial':
      return `${label} · 已完成 ${logProgress(props.habit, props.logs.find((log) => log.logDate === day.date))}/${Math.max(1, props.habit.targetQuantity)}（点击继续）`
    case 'none':
      return `${label} · 未打卡（点击打卡）`
    case 'future':
      return `${label} · 未来`
    default:
      return `${label} · 无需打卡`
  }
}

function cellClass(date: string, inMonth: boolean): string {
  const state = stateFor(date)
  if (state === 'done') return 'bg-[var(--accent)] text-[var(--accent-fg)]'
  if (state === 'partial') {
    return 'border border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
  }
  if (state === 'none') {
    return inMonth
      ? 'bg-[var(--fill)] text-[var(--text-muted)]'
      : 'bg-[var(--fill)] text-[var(--text-muted)] opacity-40'
  }
  if (state === 'future') {
    return 'bg-[var(--fill)] text-[var(--text-muted)] opacity-55'
  }
  return 'border border-dashed border-[var(--border)] text-[var(--text-soft)] opacity-50'
}

function progressFor(date: string): number {
  return logProgress(
    props.habit,
    props.logs.find((log) => log.logDate === date)
  )
}

function logFallback(log: HabitLog): string {
  if (props.habit.goalType === 'quantity') {
    return `完成 ${log.quantity} 次`
  }
  return '已打卡'
}
</script>

<template>
  <div class="flex min-h-full flex-col gap-3 p-5">
    <header class="flex items-center gap-2.5">
      <span
        class="grid size-9 shrink-0 place-items-center rounded-full text-[20px] leading-none shadow-[var(--shadow-xs)]"
        :style="{ background: HABIT_ICON_BACKGROUND }"
        aria-hidden="true"
      >
        {{ habit.icon }}
      </span>
      <h2 class="m-0 min-w-0 flex-1 truncate text-[19px] font-bold tracking-[-0.01em]">
        {{ habit.title }}
      </h2>
      <span
        v-if="habit.pausedAt"
        class="shrink-0 rounded-md bg-[var(--fill)] px-1.5 py-0.5 text-[10.5px] text-[var(--text-muted)]"
      >
        已暂停
      </span>
      <button
        type="button"
        class="grid size-7 shrink-0 place-items-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
        aria-label="习惯操作"
        aria-haspopup="menu"
        @click="emit('menu', $event)"
      >
        <Ellipsis :size="17" aria-hidden="true" />
      </button>
    </header>

    <div class="grid grid-cols-2 gap-2.5">
      <div
        v-for="card in cards"
        :key="card.key"
        class="rounded-xl border border-[var(--border)] bg-[var(--panel)] px-3 py-2 shadow-[var(--shadow-xs)]"
      >
        <div class="flex items-center gap-1.5 text-[11.5px] leading-4 text-[var(--text-muted)]">
          <span
            class="grid size-[18px] shrink-0 place-items-center rounded-md"
            :style="{ backgroundColor: card.tint, color: card.color }"
            aria-hidden="true"
          >
            <component :is="card.icon" :size="11" :stroke-width="2.4" />
          </span>
          <span class="truncate">{{ card.label }}</span>
        </div>
        <div class="mt-1.5 flex items-baseline gap-1">
          <span class="text-[20px] leading-none font-bold tracking-[-0.01em] tabular-nums">
            {{ card.value }}
          </span>
          <span class="text-[11px] font-medium text-[var(--text-muted)]">{{ card.unit }}</span>
        </div>
      </div>
    </div>

    <section
      class="rounded-xl border border-[var(--border)] bg-[var(--panel)] px-3.5 pt-2.5 pb-3 shadow-[var(--shadow-xs)]"
      aria-label="月历"
    >
      <div class="flex items-center justify-between">
        <button
          type="button"
          class="grid size-7 place-items-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
          aria-label="上个月"
          @click="shift(-1)"
        >
          <ChevronLeft :size="15" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="rounded-md px-2 py-1 text-[13.5px] font-semibold tracking-[-0.01em] transition-colors hover:bg-[var(--fill)]"
          title="回到本月"
          @click="goToday"
        >
          {{ monthTitle }}
        </button>
        <button
          type="button"
          class="grid size-7 place-items-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
          aria-label="下个月"
          @click="shift(1)"
        >
          <ChevronRight :size="15" aria-hidden="true" />
        </button>
      </div>

      <div class="mt-2 grid grid-cols-7 text-center text-[11px] text-[var(--text-muted)]">
        <span v-for="label in CALENDAR_WEEKDAY_LABELS" :key="label">{{ label.slice(1) }}</span>
      </div>

      <div class="mt-1 grid grid-cols-7 gap-y-0.5">
        <button
          v-for="day in days"
          :key="day.date"
          type="button"
          :disabled="!canToggle(day.date, day.inMonth)"
          :title="dayTitle(day)"
          :class="
            cn(
              'flex flex-col items-center gap-0.5 rounded-lg py-0.5 transition-colors',
              canToggle(day.date, day.inMonth) && 'cursor-pointer hover:bg-[var(--fill)]',
              !canToggle(day.date, day.inMonth) && 'cursor-default'
            )
          "
          @click="emit('toggle-day', day.date)"
        >
          <span
            :class="
              cn(
                'text-[11.5px] leading-4 tabular-nums',
                !day.inMonth && 'text-[var(--text-soft)] opacity-60',
                day.inMonth && day.isToday && 'font-semibold text-[var(--accent)]',
                day.inMonth && !day.isToday && 'text-[var(--text-secondary)]'
              )
            "
          >
            {{ day.day }}
          </span>
          <span
            :class="
              cn(
                'grid size-[26px] place-items-center rounded-full text-[9px] font-semibold transition-colors',
                cellClass(day.date, day.inMonth)
              )
            "
            aria-hidden="true"
          >
            <Check
              v-if="stateFor(day.date) === 'done' && day.inMonth"
              :size="13"
              :stroke-width="3"
            />
            <span v-else-if="stateFor(day.date) === 'partial' && day.inMonth">
              {{ progressFor(day.date) }}
            </span>
          </span>
        </button>
      </div>
    </section>

    <section
      class="rounded-xl border border-[var(--border)] bg-[var(--panel)] px-3.5 py-3 shadow-[var(--shadow-xs)]"
      aria-label="打卡日志"
    >
      <h3 class="m-0 text-[13.5px] font-semibold tracking-[-0.01em]">
        {{ cursor.month }}月打卡日志
      </h3>
      <ul v-if="monthLogs.length > 0" class="mt-1.5 m-0 flex list-none flex-col divide-y divide-[var(--border)] p-0">
        <li v-for="log in monthLogs" :key="log.id">
          <button
            type="button"
            class="flex w-full items-start gap-2 py-2 text-left transition-colors hover:opacity-80"
            :title="`${monthDayLabel(log.logDate)} · 点击编辑日志`"
            @click="emit('open-log', log)"
          >
            <span class="w-[52px] shrink-0 pt-0.5 text-[11.5px] text-[var(--text-muted)]">
              {{ monthDayLabel(log.logDate) }}
            </span>
            <span v-if="log.mood" class="shrink-0 text-[15px] leading-5" aria-hidden="true">
              {{ moodEmoji(log.mood) }}
            </span>
            <span class="min-w-0 flex-1 text-[12px] leading-5 break-words text-[var(--text-secondary)]">
              {{ log.note || logFallback(log) }}
            </span>
            <span
              v-if="habit.goalType === 'quantity'"
              class="shrink-0 pt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]"
            >
              {{ log.quantity }}次
            </span>
          </button>
        </li>
      </ul>
      <p v-else class="m-0 mt-2 text-[12px] text-[var(--text-muted)]">这个月还没有打卡日志</p>
    </section>
  </div>
</template>