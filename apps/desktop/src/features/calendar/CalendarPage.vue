<script setup lang="ts">
import {
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Flag,
  X
} from '@lucide/vue'
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useShellStore } from '../../app/shell-store'
import { useWorkspaceStore } from '../../app/workspace'
import type { Task } from '../../api'
import {
  CALENDAR_WEEKDAY_LABELS,
  layoutMonth,
  layoutWeek,
  monthGrid,
  monthLabel,
  shiftMonth,
  weekGrid,
  weekRangeLabel,
  weekdayOf,
  type CalendarBar
} from '../../calendar-month'
import { cn } from '../../shared/lib/cn'
import { listColor } from '../../shared/lib/list-color'
import { listIconComponent } from '../../shared/lib/list-icon'
import { lunarFull, lunarShort } from '../../lunar'
import {
  addCalendarDays,
  formatTaskDate,
  localDateInZone,
  taskDateSpan,
  taskScheduleLabel
} from '../../task-views'

type CalendarView = 'year' | 'month' | 'week'

const VIEW_OPTIONS: Array<{ id: CalendarView; label: string; title: string }> = [
  { id: 'year', label: '年', title: '年视图' },
  { id: 'month', label: '月', title: '月视图' },
  { id: 'week', label: '周', title: '周视图' },
]
const WEEKDAY_SHORT = ['日', '一', '二', '三', '四', '五', '六'] as const


const workspace = useWorkspaceStore()
const shell = useShellStore()
const router = useRouter()
const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
const now = new Date()
const today = localDateInZone(now, timeZone)
const view = ref<CalendarView>('month')
const cursor = ref({ year: now.getFullYear(), month: now.getMonth() + 1 })
const monthTitle = computed(() => monthLabel(cursor.value.year, cursor.value.month))
const days = computed(() => monthGrid(cursor.value.year, cursor.value.month, today))
const calendarTasks = computed(() =>
  workspace.taskItems.filter((task) => task.status !== 'archived')
)
const weeks = computed(() => layoutMonth(calendarTasks.value, days.value, timeZone))
const YEAR_MONTH_NAMES = [
  '一月', '二月', '三月', '四月', '五月', '六月',
  '七月', '八月', '九月', '十月', '十一月', '十二月'
] as const
const YEAR_WEEKDAY_LABELS = ['日', '一', '二', '三', '四', '五', '六'] as const
const weekAnchor = ref(today)
const weekDays = computed(() => weekGrid(weekAnchor.value, today))
const weekTitle = computed(() => weekRangeLabel(weekDays.value))
const weekLayout = computed(() =>
  layoutWeek(calendarTasks.value, weekDays.value, timeZone, 8)
)
const todayColumn = computed(() =>
  days.value.some((day) => day.isToday) ? weekdayOf(today) : -1
)

const yearTitle = computed(() => `${cursor.value.year}年`)
const yearMonths = computed(() =>
  YEAR_MONTH_NAMES.map((name, index) => ({
    name,
    month: index + 1,
    days: monthGrid(cursor.value.year, index + 1, today)
  }))
)
const prevLabel = computed(() =>
  view.value === 'year' ? '上一年' : view.value === 'week' ? '上一周' : '上个月'
)
const nextLabel = computed(() =>
  view.value === 'year' ? '下一年' : view.value === 'week' ? '下一周' : '下个月'
)

function shiftMonthView(delta: number): void {
  cursor.value = shiftMonth(cursor.value.year, cursor.value.month, delta)
}

function shiftPeriod(delta: number): void {
  if (view.value === 'year') {
    cursor.value = { ...cursor.value, year: cursor.value.year + delta }
    return
  }
  if (view.value === 'week') {
    weekAnchor.value = addCalendarDays(weekAnchor.value, delta * 7)
    return
  }
  shiftMonthView(delta)
}

function goToday(): void {
  const current = new Date()
  const currentDate = localDateInZone(current, timeZone)
  cursor.value = { year: current.getFullYear(), month: current.getMonth() + 1 }
  weekAnchor.value = currentDate
}

function openMonthAt(date: string): void {
  const [year, month] = date.split('-').map((part) => Number(part))
  if (!year || !month) return
  cursor.value = { year, month }
  view.value = 'month'
}

function selectView(next: CalendarView): void {
  if (next === view.value) return
  if (next === 'week') {
    const currentToday = localDateInZone(new Date(), timeZone)
    const cursorMonth = `${cursor.value.year}-${String(cursor.value.month).padStart(2, '0')}`
    weekAnchor.value = currentToday.startsWith(cursorMonth) ? currentToday : `${cursorMonth}-01`
  }
  if (next === 'month') {
    cursor.value = {
      year: Number(weekAnchor.value.slice(0, 4)),
      month: Number(weekAnchor.value.slice(5, 7))
    }
  }
  view.value = next
}

function listFor(task: Task) {
  return workspace.lists.find((list) => list.id === task.listId) ?? null
}

function colorFor(task: Task): string {
  return listFor(task)?.color ?? listColor(task.listId)
}

function barStyle(bar: CalendarBar): Record<string, string> {
  const color = colorFor(bar.task)
  return {
    left: `calc(${(bar.startCol / 7) * 100}% + 2px)`,
    width: `calc(${((bar.endCol - bar.startCol + 1) / 7) * 100}% - 4px)`,
    top: `${28 + bar.lane * 20}px`,
    backgroundColor: `color-mix(in srgb, ${color} 16%, var(--panel))`,
    color: `color-mix(in srgb, ${color} 55%, var(--text))`
  }
}

function barTitle(bar: CalendarBar): string {
  const list = listFor(bar.task)
  const schedule = taskScheduleLabel(bar.task, timeZone)
  return [bar.task.title, schedule, list?.name].filter(Boolean).join(' · ')
}

function weekBarStyle(bar: CalendarBar): Record<string, string> {
  const color = colorFor(bar.task)
  return {
    left: `calc(${(bar.startCol / 7) * 100}% + 3px)`,
    width: `calc(${((bar.endCol - bar.startCol + 1) / 7) * 100}% - 6px)`,
    top: `${8 + bar.lane * 26}px`,
    backgroundColor: `color-mix(in srgb, ${color} 14%, var(--panel))`,
    color: `color-mix(in srgb, ${color} 55%, var(--text))`
  }
}

const PRIORITY_LABELS = ['无', '低', '中', '高', '紧急']
const PRIORITY_COLORS = [
  'var(--priority-none)',
  'var(--priority-low)',
  'var(--priority-medium)',
  'var(--priority-high)',
  'var(--priority-urgent)'
]

function priorityLabel(priority: number): string {
  return PRIORITY_LABELS[priority] ?? '无'
}

function priorityColor(priority: number): string {
  return PRIORITY_COLORS[priority] ?? 'var(--priority-none)'
}

function taskKey(task: Task): string {
  return `# ${task.id.replace(/-/g, '').slice(0, 6).toUpperCase()}`
}

function statusLabel(status: Task['status']): string {
  if (status === 'done') return '已完成'
  if (status === 'in_progress') return '进行中'
  if (status === 'archived') return '已归档'
  return '待办'
}

function popoverDateLabel(task: Task): string {
  const span = taskDateSpan(task, timeZone)
  if (!span) return '未安排'
  const currentToday = localDateInZone(new Date(), timeZone)
  const start = formatTaskDate(span.start, currentToday)
  if (span.start === span.end) return start
  const end = formatTaskDate(span.end, currentToday)
  const days =
    Math.round(
      (Date.parse(`${span.end}T00:00:00Z`) - Date.parse(`${span.start}T00:00:00Z`)) /
        86400000
    ) + 1
  return `${start} → ${end} · ${days} 天`
}

const popoverTask = ref<Task | null>(null)
const popoverPosition = ref<{ left: number; top: number } | null>(null)
const popover = ref<HTMLElement | null>(null)
const popoverStyle = computed(() => {
  const position = popoverPosition.value
  return position ? { left: `${position.left}px`, top: `${position.top}px` } : {}
})

function closeTaskPopover(): void {
  popoverTask.value = null
  popoverPosition.value = null
}

function openTaskPopover(event: MouseEvent, task: Task): void {
  const target = event.currentTarget
  if (!(target instanceof HTMLElement)) return
  const rect = target.getBoundingClientRect()
  const width = Math.min(360, Math.max(240, window.innerWidth - 24))
  const left = Math.min(
    Math.max(12, rect.left),
    Math.max(12, window.innerWidth - width - 12)
  )
  const estimatedHeight = 330
  const below = rect.bottom + 8
  const top =
    below + estimatedHeight <= window.innerHeight - 12
      ? below
      : Math.max(12, rect.top - estimatedHeight - 8)
  popoverTask.value = task
  popoverPosition.value = { left, top }
}

async function toggleSelectedTask(): Promise<void> {
  const task = popoverTask.value
  if (!task) return
  await workspace.setTaskStatus(task, task.status === 'done' ? 'todo' : 'done')
  closeTaskPopover()
}

async function openTask(task: Task): Promise<void> {
  closeTaskPopover()
  await router.push('/tasks')
  await nextTick()
  shell.selectTaskMenu('all')
  shell.selectTask(task.id)
}

function onPopoverKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && popoverTask.value) {
    event.stopPropagation()
    closeTaskPopover()
  }
}

function onDocumentPointerDown(event: PointerEvent): void {
  if (!popoverTask.value) return
  const target = event.target
  if (popover.value && target instanceof Node && popover.value.contains(target)) return
  closeTaskPopover()
}

onMounted(() => {
  document.addEventListener('pointerdown', onDocumentPointerDown, true)
  window.addEventListener('resize', closeTaskPopover)
  window.addEventListener('scroll', closeTaskPopover, true)
  window.addEventListener('keydown', onPopoverKeydown)
})

onUnmounted(() => {
  document.removeEventListener('pointerdown', onDocumentPointerDown, true)
  window.removeEventListener('resize', closeTaskPopover)
  window.removeEventListener('scroll', closeTaskPopover, true)
  window.removeEventListener('keydown', onPopoverKeydown)
})

</script>

<template>
  <section
    class="flex h-full min-h-0 flex-col bg-[var(--panel)]"
    aria-labelledby="calendar-heading"
  >
    <header
      class="flex shrink-0 flex-wrap items-center gap-2 border-b border-[var(--border)] px-4 py-2.5"
      data-tauri-drag-region="deep"
    >
      <div class="flex items-center gap-1">
        <button
          type="button"
          class="grid size-7 place-items-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
          :aria-label="prevLabel"
          @click="shiftPeriod(-1)"
        >
          <ChevronLeft :size="15" aria-hidden="true" />
        </button>
        <h1
          id="calendar-heading"
          class="m-0 min-w-[104px] text-center text-[14px] font-semibold tracking-[-0.01em]"
        >
          {{ view === 'year' ? yearTitle : view === 'month' ? monthTitle : weekTitle }}
        </h1>
        <button
          type="button"
          class="grid size-7 place-items-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
          :aria-label="nextLabel"
          @click="shiftPeriod(1)"
        >
          <ChevronRight :size="15" aria-hidden="true" />
        </button>
      </div>

      <button
        type="button"
        class="rounded-md border border-[var(--border)] px-2 py-1 text-[11px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
        @click="goToday"
      >
        今天
      </button>

      <div
        class="ml-auto flex items-center gap-0.5 rounded-lg bg-[var(--fill)] p-0.5"
        role="tablist"
        aria-label="日历视图"
      >
        <button
          v-for="option in VIEW_OPTIONS"
          :key="option.id"
          type="button"
          role="tab"
          :aria-selected="view === option.id"
          :title="option.title"
          :class="
            cn(
              'h-7 rounded-md px-2.5 text-[11px] transition-colors',
              view === option.id
                ? 'bg-[var(--panel)] font-medium text-[var(--text)] shadow-[var(--shadow-xs)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text)]'
            )
          "
          @click="selectView(option.id)"
        >
          {{ option.label }}
        </button>
      </div>
    </header>

    <div v-if="view === 'month'" class="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div class="grid shrink-0 grid-cols-7 border-b border-[var(--border)]">
        <div
          v-for="(label, index) in CALENDAR_WEEKDAY_LABELS"
          :key="label"
          class="relative px-2 py-1.5 text-[10.5px] font-medium"
          :class="index === todayColumn ? 'text-[var(--text)]' : 'text-[var(--text-muted)]'"
        >
          {{ label }}
          <span
            v-if="index === todayColumn"
            class="absolute inset-x-0 bottom-0 h-[2px] bg-[var(--text)]"
            aria-hidden="true"
          />
        </div>
      </div>

      <div class="min-h-0 flex-1 overflow-y-auto border-l border-[var(--border)]">
        <div
          v-for="(week, weekIndex) in weeks"
          :key="weekIndex"
          class="relative grid grid-cols-7"
        >
          <div
            v-for="(day, col) in week.days"
            :key="day.date"
            :class="
              cn(
                'relative min-h-[108px] border-r border-b border-[var(--border)] px-1.5 pt-1',
                !day.inMonth && 'calendar-hatched',
                col === todayColumn && 'calendar-today-column',
                day.isToday && 'calendar-today'
              )
            "
          >
            <div class="flex items-center gap-1.5">
              <span
                :class="
                  cn(
                    'grid size-5 shrink-0 place-items-center rounded-full text-[12px] tabular-nums',
                    day.isToday
                      ? 'bg-[var(--accent)] font-semibold text-[var(--accent-fg)]'
                      : day.inMonth
                        ? 'text-[var(--text-secondary)]'
                        : 'text-[var(--text-soft)]'
                  )
                "
              >
                {{ day.day }}
              </span>
              <span
                class="ml-auto shrink-0 text-[9.5px] whitespace-nowrap text-[var(--text-soft)]"
                :title="lunarFull(day.date)"
              >
                {{ lunarShort(day.date) }}
              </span>
              <span
                v-if="week.hidden[col]"
                class="shrink-0 rounded bg-[var(--panel)] px-1 text-[9px] tabular-nums text-[var(--text-muted)]"
                :title="`${week.hidden[col]} 个任务未显示`"
              >
                +{{ week.hidden[col] }}
              </span>
            </div>
          </div>

          <button
            v-for="bar in week.bars"
            :key="bar.key"
            type="button"
            class="absolute z-10 flex h-[18px] cursor-pointer items-center justify-start gap-1.5 overflow-hidden rounded-md py-0 pr-1.5 pl-1 text-left text-[10.5px] shadow-[var(--shadow-xs)] transition-[filter] hover:brightness-95"
            :class="
              cn(
                bar.continuesBefore && 'rounded-l-none',
                bar.continuesAfter && 'rounded-r-none',
                bar.task.status === 'done' && 'opacity-55'
              )
            "
            :style="barStyle(bar)"
            :title="barTitle(bar)"
            @click.stop="openTaskPopover($event, bar.task)"
          >
            <span
              class="grid size-3.5 shrink-0 place-items-center rounded-[4px] text-white"
              :style="{ backgroundColor: colorFor(bar.task) }"
              aria-hidden="true"
            >
              <component
                :is="listIconComponent(listFor(bar.task)?.icon)"
                :size="9"
                :stroke-width="2.6"
              />
            </span>
            <span
              class="min-w-0 truncate"
              :class="bar.task.status === 'done' && 'line-through'"
            >
              {{ bar.task.title }}
            </span>
          </button>
        </div>
      </div>
    </div>

    <div v-else-if="view === 'week'" class="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div class="grid shrink-0 grid-cols-7 border-b border-[var(--border)]">
        <div
          v-for="day in weekDays"
          :key="day.date"
          class="relative flex items-center gap-1.5 border-r border-[var(--border)] px-1.5 py-2 last:border-r-0"
          :class="cn(day.isToday && 'bg-[var(--fill)]')"
        >
          <span
            v-if="day.isToday"
            class="absolute inset-x-0 top-0 h-[2px] bg-[var(--text)]"
            aria-hidden="true"
          />
          <span class="shrink-0 text-[10.5px] font-medium text-[var(--text-muted)]">
            {{ WEEKDAY_SHORT[day.weekday] }}
          </span>
          <span
            :class="
              cn(
                'shrink-0 text-[14px] tabular-nums',
                day.isToday
                  ? 'font-semibold text-[var(--text)]'
                  : 'text-[var(--text)]'
              )
            "
          >
            {{ day.day }}
          </span>
          <span
            class="ml-auto shrink-0 text-[9.5px] whitespace-nowrap text-[var(--text-soft)]"
            :title="lunarFull(day.date)"
          >
            {{ lunarShort(day.date) }}
          </span>
        </div>
      </div>

      <div class="min-h-0 flex-1 overflow-y-auto border-l border-[var(--border)]">
        <div class="relative grid h-full min-h-[420px] grid-cols-7">
          <div
            v-for="(day, col) in weekDays"
            :key="day.date"
            :class="
              cn(
                'relative border-r border-[var(--border)]',
                (day.weekday === 0 || day.weekday === 6) && 'calendar-hatched',
                day.isToday && 'calendar-today-column'
              )
            "
          >
            <span
              v-if="weekLayout.hidden[col]"
              class="absolute right-1 bottom-1 z-20 rounded bg-[var(--panel)] px-1 text-[9px] tabular-nums text-[var(--text-muted)]"
              :title="`${weekLayout.hidden[col]} 个任务未显示`"
            >
              +{{ weekLayout.hidden[col] }}
            </span>
          </div>

          <button
            v-for="bar in weekLayout.bars"
            :key="bar.key"
            type="button"
            class="absolute z-10 flex h-[22px] cursor-pointer items-center gap-1.5 overflow-hidden rounded-md py-0 pr-1.5 pl-1 text-left text-[11px] shadow-[var(--shadow-xs)] transition-[filter] hover:brightness-95"
            :class="
              cn(
                bar.continuesBefore && 'rounded-l-none',
                bar.continuesAfter && 'rounded-r-none',
                bar.task.status === 'done' && 'opacity-55'
              )
            "
            :style="weekBarStyle(bar)"
            :title="barTitle(bar)"
            @click.stop="openTaskPopover($event, bar.task)"
          >
            <span
              class="grid size-3.5 shrink-0 place-items-center rounded-[4px] text-white"
              :style="{ backgroundColor: colorFor(bar.task) }"
              aria-hidden="true"
            >
              <component
                :is="listIconComponent(listFor(bar.task)?.icon)"
                :size="9"
                :stroke-width="2.6"
              />
            </span>
            <span
              class="min-w-0 truncate text-[11px] leading-4 font-medium"
              :class="bar.task.status === 'done' && 'line-through'"
            >
              {{ bar.task.title }}
            </span>
          </button>
        </div>
      </div>
    </div>

    <div v-else class="min-h-0 flex-1 overflow-y-auto">
      <div
        class="grid gap-x-6 gap-y-7 px-4 py-4 [grid-template-columns:repeat(auto-fill,minmax(190px,1fr))]"
      >
        <section
          v-for="month in yearMonths"
          :key="month.month"
          :aria-label="`${yearTitle}${month.name}`"
        >
          <h2 class="m-0 mb-2 text-[13px] font-semibold tracking-[-0.01em]">
            {{ month.name }}
          </h2>
          <div class="grid grid-cols-7">
            <span
              v-for="label in YEAR_WEEKDAY_LABELS"
              :key="label"
              class="grid h-6 place-items-center text-[10px] font-medium text-[var(--text-muted)]"
              aria-hidden="true"
            >
              {{ label }}
            </span>
            <button
              v-for="day in month.days"
              :key="day.date"
              type="button"
              class="grid h-6 place-items-center rounded-[4px] transition-colors"
              :class="
                cn(
                  (day.weekday === 0 || day.weekday === 6) && 'bg-[var(--fill)]',
                  day.inMonth
                    ? 'hover:bg-[var(--fill-strong)]'
                    : 'opacity-60 hover:bg-[var(--fill-strong)]'
                )
              "
              :aria-label="`${Number(day.date.slice(5, 7))}月${day.day}日`"
              :title="day.date"
              @click="openMonthAt(day.date)"
            >
              <span
                class="grid size-6 place-items-center rounded-full text-[11px] tabular-nums"
                :class="
                  day.isToday && day.inMonth
                    ? 'bg-[var(--accent)] font-semibold text-[var(--accent-fg)]'
                    : day.inMonth
                      ? 'text-[var(--text-secondary)]'
                      : 'text-[var(--text-soft)]'
                "
              >
                {{ day.day }}
              </span>
            </button>
          </div>
        </section>
      </div>
    </div>

    <Teleport to="body">
      <div
        v-if="popoverTask && popoverPosition"
        ref="popover"
        class="fixed z-50 w-[min(360px,calc(100vw-24px))] rounded-xl border border-[var(--border)] bg-[var(--panel)] p-3 text-[var(--text)] shadow-[var(--shadow-overlay)]"
        :style="popoverStyle"
        role="dialog"
        :aria-label="popoverTask.title"
      >
        <div class="flex items-start gap-2">
          <span
            class="grid size-5 shrink-0 place-items-center rounded-[5px] text-white"
            :style="{ backgroundColor: colorFor(popoverTask) }"
            aria-hidden="true"
          >
            <component
              :is="listIconComponent(listFor(popoverTask)?.icon)"
              :size="11"
              :stroke-width="2.5"
            />
          </span>
          <div class="min-w-0 flex-1">
            <div
              class="flex min-w-0 items-baseline gap-1 text-[10.5px] text-[var(--text-muted)]"
            >
              <span class="shrink-0 tabular-nums">{{ taskKey(popoverTask) }}</span>
              <template v-if="listFor(popoverTask)">
                <span class="shrink-0">·</span>
                <span class="truncate">{{ listFor(popoverTask)?.name }}</span>
              </template>
            </div>
            <h3 class="m-0 mt-1 line-clamp-2 text-[15px] leading-5 font-semibold">
              {{ popoverTask.title }}
            </h3>
          </div>
          <button
            type="button"
            class="grid size-6 shrink-0 place-items-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
            aria-label="关闭任务详情"
            @click="closeTaskPopover"
          >
            <X :size="13" aria-hidden="true" />
          </button>
        </div>

        <dl class="mt-3 grid gap-1.5 text-[12px]">
          <div class="flex gap-3">
            <dt class="w-12 shrink-0 text-[var(--text-muted)]">日期</dt>
            <dd class="m-0 min-w-0 flex-1">{{ popoverDateLabel(popoverTask) }}</dd>
          </div>
          <div class="flex gap-3">
            <dt class="w-12 shrink-0 text-[var(--text-muted)]">清单</dt>
            <dd class="m-0 min-w-0 flex-1 truncate">
              {{ listFor(popoverTask)?.name ?? '未指定' }}
            </dd>
          </div>
          <div class="flex gap-3">
            <dt class="w-12 shrink-0 text-[var(--text-muted)]">优先级</dt>
            <dd class="m-0 flex items-center gap-1">
              <Flag
                :size="11"
                :style="{ color: priorityColor(popoverTask.priority) }"
                aria-hidden="true"
              />
              {{ priorityLabel(popoverTask.priority) }}
            </dd>
          </div>
          <div class="flex gap-3">
            <dt class="w-12 shrink-0 text-[var(--text-muted)]">状态</dt>
            <dd class="m-0">{{ statusLabel(popoverTask.status) }}</dd>
          </div>
        </dl>

        <div class="mt-3 flex items-center gap-2 border-t border-[var(--border)] pt-3">
          <button
            type="button"
            class="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--panel)] text-[12px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill)]"
            @click="toggleSelectedTask"
          >
            <Check :size="13" aria-hidden="true" />
            {{ popoverTask.status === 'done' ? '取消完成' : '标记完成' }}
          </button>
          <button
            type="button"
            class="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg bg-[var(--solid)] text-[12px] font-medium text-[var(--solid-fg)] transition-[filter] hover:brightness-105"
            @click="openTask(popoverTask)"
          >
            打开任务
            <ArrowUpRight :size="13" aria-hidden="true" />
          </button>
        </div>
        <p class="mt-2 mb-0 text-[10.5px] text-[var(--text-muted)]">
          点击外部或按 Esc 关闭
        </p>
      </div>
    </Teleport>
  </section>
</template>

<style scoped>
.calendar-hatched {
  background-image: repeating-linear-gradient(
    45deg,
    transparent 0,
    transparent 7px,
    color-mix(in srgb, var(--text) 5%, transparent) 7px,
    color-mix(in srgb, var(--text) 5%, transparent) 8px
  );
}

.calendar-today-column {
  background-color: color-mix(in srgb, var(--text) 2%, transparent);
}

.calendar-today {
  background-color: color-mix(in srgb, var(--text) 4%, transparent);
}

/* week view */
</style>
