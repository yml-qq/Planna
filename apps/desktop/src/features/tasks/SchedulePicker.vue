<script setup lang="ts">
import { CalendarDays, ChevronLeft, ChevronRight } from '@lucide/vue'
import { computed, nextTick, ref } from 'vue'
import { cn } from '../../shared/lib/cn'
import { useAnchoredPanel } from '../../shared/lib/use-anchored-panel'
import { addCalendarDays, formatTaskClock, localDateInZone } from '../../task-views'
import TimePicker from './TimePicker.vue'

interface ScheduleValue {
  date: string
  startAt: string | null
  dueAt: string | null
}

const props = withDefaults(
  defineProps<{
    date: string
    startAt: string | null
    dueAt: string | null
    ariaLabel?: string
    placeholder?: string
    variant?: 'field' | 'chip'
  }>(),
  {
    ariaLabel: '选择日期或时间段',
    placeholder: '日期',
    variant: 'field'
  }
)

const emit = defineEmits<{
  change: [value: ScheduleValue]
}>()

const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
const today = localDateInZone(new Date(), timeZone)
const weekdayLabels = ['一', '二', '三', '四', '五', '六', '日']
const trigger = ref<HTMLButtonElement | null>(null)
const panel = ref<HTMLElement | null>(null)
const { open, style, show, close, position } = useAnchoredPanel(trigger, panel, {
  minWidth: 300,
  maxHeight: 500
})
const tab = ref<'date' | 'range'>('date')
const cursor = ref(new Date())
const startDate = ref(today)
const endDate = ref(today)
const editingRangeEnd = ref(false)
const startTime = ref('09:00')
const endTime = ref('10:00')
const rangeError = ref('')
const selectedDate = ref('')
const selectedTime = ref('')

const hasRange = computed(() => props.startAt !== null && props.dueAt !== null)

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

function isoDate(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function parseDate(value: string): Date | null {
  const [year = 0, month = 0, day = 0] = value.split('-').map(Number)
  if (!year || !month || !day) return null
  return new Date(year, month - 1, day)
}

function dateFromInstant(value: string): string {
  const instant = new Date(value)
  return Number.isNaN(instant.getTime()) ? '' : isoDate(instant)
}

function timeFromInstant(value: string): string {
  const instant = new Date(value)
  return Number.isNaN(instant.getTime())
    ? ''
    : `${pad(instant.getHours())}:${pad(instant.getMinutes())}`
}

function combine(date: string, time: string): string | null {
  const day = parseDate(date)
  const [hour = Number.NaN, minute = Number.NaN] = time.split(':').map(Number)
  if (!day || !Number.isInteger(hour) || !Number.isInteger(minute)) return null
  return new Date(
    day.getFullYear(),
    day.getMonth(),
    day.getDate(),
    hour,
    minute,
    0,
    0
  ).toISOString()
}

function formatDate(value: string): string {
  if (value === '') return ''
  if (value === today) return '今天'
  if (value === addCalendarDays(today, -1)) return '昨天'
  if (value === addCalendarDays(today, 1)) return '明天'
  if (value === addCalendarDays(today, 2)) return '后天'
  const date = parseDate(value)
  if (!date) return value
  const label = `${date.getMonth() + 1}月${date.getDate()}日`
  return date.getFullYear() === Number(today.slice(0, 4))
    ? label
    : `${date.getFullYear()}年${label}`
}

const display = computed(() => {
  if (hasRange.value && props.startAt && props.dueAt) {
    const startDate = dateFromInstant(props.startAt)
    const endDate = dateFromInstant(props.dueAt)
    const start = timeFromInstant(props.startAt)
    const end = timeFromInstant(props.dueAt)
    if (startDate === endDate) return `${formatDate(startDate)} ${start}–${end}`
    return `${formatDate(startDate)} ${start} – ${formatDate(endDate)} ${end}`
  }
  if (props.date !== '' && props.startAt === null && props.dueAt !== null) {
    const clock = formatTaskClock(props.dueAt)
    return clock === '' ? formatDate(props.date) : `${formatDate(props.date)} ${clock}`
  }
  return formatDate(props.date)
})

const monthLabel = computed(() =>
  new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long' }).format(cursor.value)
)

const cells = computed(() => {
  const first = new Date(cursor.value.getFullYear(), cursor.value.getMonth(), 1)
  const offset = (first.getDay() + 6) % 7
  const start = new Date(first.getFullYear(), first.getMonth(), 1 - offset)
  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index)
    const iso = isoDate(date)
    const range = tab.value === 'range'
    return {
      iso,
      day: date.getDate(),
      inMonth: date.getMonth() === first.getMonth(),
      isToday: iso === today,
      selected: tab.value === 'date' && iso === selectedDate.value,
      rangeStart: range && iso === startDate.value,
      rangeEnd: range && iso === endDate.value,
      inRange: range && iso > startDate.value && iso < endDate.value
    }
  })
})

function defaultRangeTimes(): { start: string; end: string } {
  const startHour = new Date().getHours() + 1
  if (startHour >= 23) return { start: '23:00', end: '23:59' }
  return { start: `${pad(startHour)}:00`, end: `${pad(startHour + 1)}:00` }
}

function defaultRangeStart(): string {
  if (props.startAt) return dateFromInstant(props.startAt) || today
  return props.date || today
}

function syncRangeFromProps(): void {
  if (props.startAt && props.dueAt) {
    startDate.value = dateFromInstant(props.startAt) || today
    endDate.value = dateFromInstant(props.dueAt) || startDate.value
    startTime.value = timeFromInstant(props.startAt) || '09:00'
    endTime.value = timeFromInstant(props.dueAt) || '10:00'
  } else {
    startDate.value = props.date || today
    endDate.value = startDate.value
    const times = defaultRangeTimes()
    startTime.value = times.start
    endTime.value = times.end
  }
  editingRangeEnd.value = false
}

function syncCursor(value: string): void {
  const date = parseDate(value) ?? parseDate(today)
  if (date) cursor.value = new Date(date.getFullYear(), date.getMonth(), 1)
}

function syncDateFromProps(): void {
  selectedDate.value = props.date || ''
  selectedTime.value =
    props.startAt === null && props.dueAt !== null ? timeFromInstant(props.dueAt) : ''
}

function selectTab(next: 'date' | 'range'): void {
  tab.value = next
  rangeError.value = ''
  syncRangeFromProps()
  if (next === 'date') syncDateFromProps()
  syncCursor(next === 'range' ? startDate.value : selectedDate.value || today)
}

function resetRangeDefaults(): void {
  const start = defaultRangeStart()
  startDate.value = start
  endDate.value = start
  const times = defaultRangeTimes()
  startTime.value = times.start
  endTime.value = times.end
  editingRangeEnd.value = false
  rangeError.value = ''
  syncCursor(start)
}

async function openPanel(): Promise<void> {
  tab.value = hasRange.value ? 'range' : 'date'
  syncRangeFromProps()
  syncDateFromProps()
  syncCursor(hasRange.value ? startDate.value : selectedDate.value || today)
  rangeError.value = ''
  await show()
  await nextTick()
  position()
  panel.value?.focus()
}

async function togglePanel(): Promise<void> {
  if (open.value) {
    close()
    return
  }
  await openPanel()
}

function shiftMonth(delta: number): void {
  const current = cursor.value
  cursor.value = new Date(current.getFullYear(), current.getMonth() + delta, 1)
}

function chooseDate(value: string): void {
  if (tab.value === 'range') {
    if (editingRangeEnd.value) {
      endDate.value = value
      if (endDate.value < startDate.value) startDate.value = endDate.value
    } else {
      startDate.value = value
      if (startDate.value > endDate.value) endDate.value = startDate.value
    }
    rangeError.value = ''
    return
  }
  selectedDate.value = value
}

function confirmRange(): void {
  const start = combine(startDate.value, startTime.value)
  const end = combine(endDate.value, endTime.value)
  if (!start || !end) {
    rangeError.value = '请选择开始和结束日期时间'
    return
  }
  if (new Date(end).getTime() <= new Date(start).getTime()) {
    rangeError.value = '结束日期时间需要晚于开始日期时间'
    return
  }
  emit('change', { date: '', startAt: start, dueAt: end })
  close()
  trigger.value?.focus()
}

function clear(): void {
  selectedDate.value = ''
  selectedTime.value = ''
  emit('change', { date: '', startAt: null, dueAt: null })
  close()
  trigger.value?.focus()
}

function confirmDate(): void {
  if (selectedDate.value === '') return
  const dueAt =
    selectedTime.value === '' ? null : combine(selectedDate.value, selectedTime.value)
  if (selectedTime.value !== '' && dueAt === null) return
  emit('change', { date: selectedDate.value, startAt: null, dueAt })
  close()
  trigger.value?.focus()
}

defineExpose({ open: openPanel })

function onPanelKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    close()
    trigger.value?.focus()
  }
}
</script>

<template>
  <div
    :class="
      cn(
        'relative min-w-0',
        variant === 'chip' &&
          cn(
            'inline-flex items-center rounded-full border text-[11px] transition-colors',
            date !== '' || hasRange
              ? hasRange
                ? 'border-transparent bg-[color-mix(in_srgb,var(--accent)_12%,transparent)] text-[var(--accent)]'
                : 'border-transparent bg-[color-mix(in_srgb,var(--success)_14%,transparent)] text-[var(--success)]'
              : 'border-[var(--border)] bg-[var(--panel)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--fill)]'
          )
      )
    "
  >
    <button
      ref="trigger"
      type="button"
      :class="
        cn(
          'min-w-0 items-center gap-1.5 text-left transition-[border-color,box-shadow,background-color] focus:outline-none disabled:cursor-not-allowed disabled:opacity-50',
          variant === 'chip'
            ? 'inline-flex h-7 w-auto bg-transparent px-2.5 text-current'
            : 'flex h-[var(--row)] w-full rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 text-[length:var(--font-ui)] shadow-[var(--shadow-xs)] hover:border-[var(--border-strong)] hover:bg-[var(--panel-raised)] focus:border-[var(--accent)] focus:shadow-[0_0_0_3px_var(--accent-soft)]'
        )
      "
      :aria-label="ariaLabel"
      :aria-expanded="open"
      :title="display || placeholder"
      aria-haspopup="dialog"
      @click="togglePanel"
      @keydown.enter.prevent="togglePanel"
      @keydown.space.prevent="togglePanel"
    >
      <CalendarDays
        :size="variant === 'chip' ? 12 : 14"
        :class="cn('shrink-0', variant === 'chip' ? 'text-current' : 'text-[var(--text-muted)]')"
        aria-hidden="true"
      />
      <span
        class="min-w-0 flex-1 truncate"
        :class="
          cn(
            variant === 'chip'
              ? 'text-current'
              : display === ''
                ? 'text-[var(--text-muted)]'
                : 'text-[var(--text)]'
          )
        "
      >
        {{ display || placeholder }}
      </span>
    </button>
    <button
      v-if="variant === 'chip' && (date !== '' || hasRange)"
      type="button"
      class="mr-0.5 grid size-5 shrink-0 place-items-center rounded-full text-current opacity-70 transition-[opacity,background-color] hover:bg-[color-mix(in_srgb,var(--success)_20%,transparent)] hover:opacity-100"
      aria-label="清除日期"
      @click.stop="clear"
    >
      <span aria-hidden="true">×</span>
    </button>

    <Teleport to="body">
      <div
        v-if="open"
        ref="panel"
        :style="style"
        class="rounded-xl border border-[var(--border)] bg-[var(--panel-raised)] p-2 shadow-[var(--shadow-overlay)] outline-none"
        role="dialog"
        tabindex="-1"
        :aria-label="ariaLabel"
        @keydown="onPanelKeydown"
      >
        <div class="mb-2 grid grid-cols-2 gap-0.5 rounded-lg bg-[var(--fill)] p-0.5">
          <button
            type="button"
            class="h-7 rounded-md text-[11px] transition-colors"
            :class="
              tab === 'date'
                ? 'bg-[var(--panel)] font-medium text-[var(--text)] shadow-[var(--shadow-xs)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text)]'
            "
            @click="selectTab('date')"
          >
            日期
          </button>
          <button
            type="button"
            class="h-7 rounded-md text-[11px] transition-colors"
            :class="
              tab === 'range'
                ? 'bg-[var(--panel)] font-medium text-[var(--text)] shadow-[var(--shadow-xs)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text)]'
            "
            @click="selectTab('range')"
          >
            时间段
          </button>
        </div>

        <div class="flex items-center justify-between gap-1 pb-1.5">
          <button
            type="button"
            class="grid size-7 place-items-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
            aria-label="上个月"
            @click="shiftMonth(-1)"
          >
            <ChevronLeft :size="15" aria-hidden="true" />
          </button>
          <span class="text-[12px] font-medium text-[var(--text)]">{{ monthLabel }}</span>
          <button
            type="button"
            class="grid size-7 place-items-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
            aria-label="下个月"
            @click="shiftMonth(1)"
          >
            <ChevronRight :size="15" aria-hidden="true" />
          </button>
        </div>

        <div class="grid grid-cols-7 gap-0.5">
          <span
            v-for="label in weekdayLabels"
            :key="label"
            class="grid h-7 place-items-center text-[10.5px] font-medium text-[var(--text-soft)]"
          >
            {{ label }}
          </span>
          <button
            v-for="cell in cells"
            :key="cell.iso"
            type="button"
            class="grid h-7 place-items-center rounded-md text-[11.5px] tabular-nums transition-colors"
            :class="
              cn(
                cell.selected || cell.rangeStart || cell.rangeEnd
                  ? 'bg-[var(--accent)] font-semibold text-[var(--accent-fg)]'
                  : cell.inRange
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)] hover:bg-[var(--accent-soft)]'
                    : cell.isToday
                      ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent)] hover:bg-[var(--accent-soft)]'
                      : cell.inMonth
                        ? 'text-[var(--text-secondary)] hover:bg-[var(--fill)] hover:text-[var(--text)]'
                        : 'text-[var(--text-soft)] hover:bg-[var(--fill)]'
              )
            "
            :aria-label="cell.iso"
            @click="chooseDate(cell.iso)"
          >
            {{ cell.day }}
          </button>
        </div>

        <div v-if="tab === 'range'" class="mt-2 grid gap-2 border-t border-[var(--border)] pt-2">
          <div class="grid grid-cols-2 gap-2">
            <label class="grid gap-1">
              <span class="text-[10.5px] font-medium text-[var(--text-muted)]">开始日期</span>
              <button
                type="button"
                class="h-8 w-full rounded-lg border px-2 text-left text-[12px] transition-colors"
                :class="
                  !editingRangeEnd
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'border-[var(--border)] bg-[var(--panel)] text-[var(--text)] hover:bg-[var(--fill)]'
                "
                :aria-pressed="!editingRangeEnd"
                @click="editingRangeEnd = false; syncCursor(startDate)"
              >
                {{ formatDate(startDate) }}
              </button>
            </label>
            <label class="grid gap-1">
              <span class="text-[10.5px] font-medium text-[var(--text-muted)]">结束日期</span>
              <button
                type="button"
                class="h-8 w-full rounded-lg border px-2 text-left text-[12px] transition-colors"
                :class="
                  editingRangeEnd
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'border-[var(--border)] bg-[var(--panel)] text-[var(--text)] hover:bg-[var(--fill)]'
                "
                :aria-pressed="editingRangeEnd"
                @click="editingRangeEnd = true; syncCursor(endDate)"
              >
                {{ formatDate(endDate) }}
              </button>
            </label>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <label class="grid gap-1">
              <span class="text-[10.5px] font-medium text-[var(--text-muted)]">开始时间</span>
              <TimePicker
                :model-value="startTime"
                aria-label="开始时间"
                @update:model-value="startTime = $event; rangeError = ''"
              />
            </label>
            <label class="grid gap-1">
              <span class="text-[10.5px] font-medium text-[var(--text-muted)]">结束时间</span>
              <TimePicker
                :model-value="endTime"
                aria-label="结束时间"
                @update:model-value="endTime = $event; rangeError = ''"
              />
            </label>
          </div>
          <p v-if="rangeError" class="m-0 text-[10.5px] text-[var(--danger)]">{{ rangeError }}</p>
          <div class="flex items-center gap-1">
            <button
              type="button"
              class="rounded-md px-2 py-1 text-[11px] text-[var(--text-muted)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
              @click="resetRangeDefaults"
            >
              清除
            </button>
            <button
              type="button"
              class="ml-auto rounded-md bg-[var(--accent)] px-2.5 py-1 text-[11px] font-medium text-[var(--accent-fg)] transition-colors hover:bg-[var(--accent-hover)]"
              @click="confirmRange"
            >
              确定
            </button>
          </div>
        </div>

        <div v-else class="mt-2 grid gap-2 border-t border-[var(--border)] pt-2">
          <div class="flex items-center gap-2">
            <span class="shrink-0 text-[10.5px] font-medium text-[var(--text-muted)]">
              时间（可选）
            </span>
            <TimePicker
              :model-value="selectedTime"
              class="min-w-0 flex-1"
              aria-label="任务时间"
              placeholder="不设置"
              @update:model-value="selectedTime = $event"
            />
            <button
              v-if="selectedTime !== ''"
              type="button"
              class="shrink-0 rounded-md px-1.5 py-1 text-[10.5px] text-[var(--text-muted)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
              @click="selectedTime = ''"
            >
              清除
            </button>
          </div>
          <div class="flex items-center gap-1">
            <button
              type="button"
              class="rounded-md px-2 py-1 text-[11px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
              @click="selectedDate = today"
            >
              今天
            </button>
            <button
              type="button"
              class="rounded-md px-2 py-1 text-[11px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
              @click="selectedDate = addCalendarDays(today, 1)"
            >
              明天
            </button>
            <button
              v-if="selectedDate !== '' || date !== ''"
              type="button"
              class="rounded-md px-2 py-1 text-[11px] text-[var(--text-muted)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--danger)]"
              @click="clear"
            >
              清除日期
            </button>
            <button
              type="button"
              class="ml-auto rounded-md bg-[var(--accent)] px-2.5 py-1 text-[11px] font-medium text-[var(--accent-fg)] transition-colors hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-40"
              :disabled="selectedDate === ''"
              @click="confirmDate"
            >
              确定
            </button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>
