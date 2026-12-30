<script setup lang="ts">
import {
  Check,
  ChevronDown,
  Clock,
  Ellipsis,
  Flame,
  LayoutGrid,
  Pause,
  Pencil,
  Play,
  Plus,
  Sparkles,
  Trash,
  X,
  Zap
} from '@lucide/vue'
import { computed, onMounted, ref, watch } from 'vue'
import { useWorkspaceStore } from '../../app/workspace'
import { weekGrid, type CalendarDay } from '../../calendar-month'
import {
  daySummary,
  habitDayState,
  habitScheduledOn,
  isLogDone,
  localDate,
  logProgress,
  type DaySummary,
  type HabitDraft
} from '../../habits'
import type { Habit, HabitLog } from '../../shared/api'
import ConfirmDialog from '../../shared/components/ConfirmDialog.vue'
import { cn } from '../../shared/lib/cn'
import { HABIT_ICON_BACKGROUND, monthDayLabel } from './display'
import HabitDialog from './HabitDialog.vue'
import HabitLogDialog from './HabitLogDialog.vue'
import HabitStatsPanel from './HabitStatsPanel.vue'

type MenuState =
  | { kind: 'header'; x: number; y: number }
  | { kind: 'habit'; habitId: string; x: number; y: number }

const workspace = useWorkspaceStore()
const today = ref(localDate())
const selectedHabitId = ref<string | null>(null)
const selectedDate = ref<string | null>(null)
const dialogOpen = ref(false)
const editingHabit = ref<Habit | null>(null)
const deletingHabit = ref<Habit | null>(null)
const journal = ref<{ habitId: string; date: string; note: string; mood: number | null } | null>(
  null
)
const menu = ref<MenuState | null>(null)

const todayDate = computed(() => today.value)
const weekDays = computed(() => weekGrid(todayDate.value, todayDate.value))
const focusedDate = computed(() => selectedDate.value ?? todayDate.value)

const selectedHabit = computed(
  () => workspace.habitItems.find((habit) => habit.id === selectedHabitId.value) ?? null
)
const selectedLogs = computed(() =>
  selectedHabit.value ? workspace.habitLogs[selectedHabit.value.id] ?? [] : []
)
const journalHabit = computed(() =>
  journal.value
    ? workspace.habitItems.find((habit) => habit.id === journal.value?.habitId) ?? null
    : null
)

const weekSummaries = computed<Record<string, DaySummary>>(() => {
  const summaries: Record<string, DaySummary> = {}
  for (const day of weekDays.value) {
    summaries[day.date] = daySummary(workspace.habitItems, workspace.habitLogs, day.date)
  }
  return summaries
})

const WEEKDAY_LABELS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const

watch(
  () => workspace.habitItems,
  (items) => {
    if (selectedHabitId.value && items.some((habit) => habit.id === selectedHabitId.value)) {
      return
    }
    selectedHabitId.value = items[0]?.id ?? null
  },
  { immediate: true }
)

const menuTarget = computed(() => menuHabit())

const menuStyle = computed(() => {
  if (!menu.value) return {}
  const viewport = typeof window !== 'undefined' ? window.innerWidth : 1280
  return {
    right: `${Math.max(8, viewport - menu.value.x)}px`,
    top: `${menu.value.y}px`
  }
})

function logsFor(habitId: string): HabitLog[] {
  return workspace.habitLogs[habitId] ?? []
}

function streakOf(habit: Habit): number {
  return workspace.habitStreaks[habit.id] ?? 0
}

function totalDoneOf(habit: Habit): number {
  return logsFor(habit.id).filter((log) => isLogDone(habit, log) && log.logDate <= todayDate.value)
    .length
}

function selectHabit(habit: Habit): void {
  selectedHabitId.value = habit.id
}

function toggleDateFilter(date: string): void {
  selectedDate.value = selectedDate.value === date ? null : date
}

function clearDateFilter(): void {
  selectedDate.value = null
}

function goToday(): void {
  today.value = localDate()
  selectedDate.value = null
}

function rowDays(habit: Habit): string[] {
  void habit
  return selectedDate.value ? [selectedDate.value] : weekDays.value.map((day) => day.date)
}

function circleState(habit: Habit, date: string) {
  return habitDayState(habit, logsFor(habit.id), date, todayDate.value)
}

function circleDisabled(habit: Habit, date: string): boolean {
  return date > todayDate.value || !habitScheduledOn(habit, date)
}

function circleProgress(habit: Habit, date: string): number {
  return logProgress(
    habit,
    logsFor(habit.id).find((log) => log.logDate === date)
  )
}

function circleClass(habit: Habit, date: string): string {
  const state = circleState(habit, date)
  if (state === 'done') return 'bg-[var(--accent)] text-[var(--accent-fg)]'
  if (state === 'partial') {
    return 'border border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
  }
  if (state === 'none') {
    return 'bg-[var(--fill)] text-transparent hover:bg-[var(--accent-soft)]'
  }
  return 'bg-[var(--fill)] text-transparent opacity-45'
}

function circleLabel(habit: Habit, date: string): string {
  const state = circleState(habit, date)
  const label = monthDayLabel(date)
  if (state === 'done') return `${habit.title} ${label} 已打卡（点击取消）`
  if (state === 'partial') {
    return `${habit.title} ${label} 已完成 ${circleProgress(habit, date)}/${Math.max(1, habit.targetQuantity)}（点击继续）`
  }
  if (state === 'none') return `${habit.title} ${label} 未打卡（点击打卡）`
  if (state === 'future') return `${habit.title} ${label} 还未到`
  return `${habit.title} ${label} 无需打卡`
}

function weekCircleClass(date: string): string {
  const status = weekSummaries.value[date]?.status ?? 'empty'
  if (status === 'complete') {
    return 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-[var(--shadow-xs)]'
  }
  if (status === 'partial') {
    return 'border-2 border-[var(--accent)] bg-[var(--accent-soft)]'
  }
  if (status === 'none') return 'habit-hatch'
  return 'bg-[var(--fill)]'
}

function weekCircleTitle(day: CalendarDay): string {
  const summary = weekSummaries.value[day.date]
  const label = monthDayLabel(day.date)
  if (!summary || summary.status === 'empty') return `${label} · 没有安排习惯`
  if (summary.status === 'complete') return `${label} · 全部完成 ${summary.completed}/${summary.scheduled}`
  return `${label} · 完成 ${summary.completed}/${summary.scheduled}`
}

async function toggleDay(habit: Habit, date: string): Promise<void> {
  if (circleDisabled(habit, date)) return
  selectedHabitId.value = habit.id
  const result = await workspace.checkInHabit(habit.id, date)
  if (result?.justCompleted && habit.autoLog) {
    journal.value = {
      habitId: habit.id,
      date,
      note: result.log.note ?? '',
      mood: result.log.mood ?? null
    }
  }
}

async function toggleDayForSelected(date: string): Promise<void> {
  if (selectedHabit.value) await toggleDay(selectedHabit.value, date)
}

function openJournalForLog(habit: Habit, log: HabitLog): void {
  journal.value = { habitId: habit.id, date: log.logDate, note: log.note, mood: log.mood }
}

function closeJournal(): void {
  journal.value = null
}

async function confirmJournal(payload: { note: string; mood: number | null }): Promise<void> {
  const current = journal.value
  if (!current) return
  const ok = await workspace.saveHabitJournal({
    habitId: current.habitId,
    logDate: current.date,
    note: payload.note,
    mood: payload.mood
  })
  if (ok) journal.value = null
}

async function disableJournal(payload: { note: string; mood: number | null }): Promise<void> {
  const current = journal.value
  if (!current) return
  if (payload.note.trim() || payload.mood !== null) {
    const saved = await workspace.saveHabitJournal({
      habitId: current.habitId,
      logDate: current.date,
      note: payload.note,
      mood: payload.mood
    })
    if (!saved) return
  }
  const ok = await workspace.patchHabit(current.habitId, { autoLog: false })
  if (ok) journal.value = null
}

function openCreate(): void {
  editingHabit.value = null
  workspace.habitError = null
  dialogOpen.value = true
}

function openEdit(habit: Habit): void {
  editingHabit.value = habit
  workspace.habitError = null
  dialogOpen.value = true
}

function closeDialog(): void {
  if (workspace.habitSaving) return
  dialogOpen.value = false
  editingHabit.value = null
}

async function saveHabit(draft: HabitDraft): Promise<void> {
  if (editingHabit.value) {
    const ok = await workspace.editHabit(editingHabit.value.id, draft)
    if (ok) {
      dialogOpen.value = false
      editingHabit.value = null
    }
    return
  }
  const created = await workspace.addHabit(draft)
  if (created) {
    dialogOpen.value = false
    selectedHabitId.value = created.id
  }
}

function openMenu(
  event: MouseEvent,
  target: { kind: 'header' } | { kind: 'habit'; habitId: string }
): void {
  event.stopPropagation()
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
  const position = { x: rect.right, y: rect.bottom + 4 }
  menu.value =
    target.kind === 'header'
      ? { kind: 'header', ...position }
      : { kind: 'habit', habitId: target.habitId, ...position }
}

function openHeaderMenu(event: MouseEvent): void {
  openMenu(event, { kind: 'header' })
}

function openHabitMenu(event: MouseEvent, habit: Habit): void {
  selectedHabitId.value = habit.id
  openMenu(event, { kind: 'habit', habitId: habit.id })
}

function menuHabit(): Habit | null {
  const current = menu.value
  if (!current || current.kind !== 'habit') return null
  return workspace.habitItems.find((habit) => habit.id === current.habitId) ?? null
}

function closeMenu(): void {
  menu.value = null
}

function editFromMenu(habit: Habit | null): void {
  closeMenu()
  if (habit) openEdit(habit)
}

async function pauseFromMenu(habit: Habit | null): Promise<void> {
  closeMenu()
  if (habit) await workspace.pauseHabit(habit.id)
}

function deleteFromMenu(habit: Habit | null): void {
  closeMenu()
  if (habit) deletingHabit.value = habit
}

async function confirmDelete(): Promise<void> {
  const habit = deletingHabit.value
  if (!habit) return
  await workspace.removeHabit(habit.id)
  deletingHabit.value = null
}

onMounted(() => {
  void workspace.refreshHabits()
})
</script>

<template>
  <div class="flex h-full min-h-0 w-full">
    <section
      class="flex h-full min-h-0 w-[54%] max-w-[640px] min-w-[360px] shrink-0 flex-col border-r border-[var(--border)] bg-[var(--panel)]"
      aria-label="习惯列表"
    >
      <header class="flex items-center gap-2 px-5 pt-2.5 pb-1">
        <h1 class="m-0 flex items-center gap-1 text-[19px] font-bold tracking-[-0.01em]">
          习惯
          <ChevronDown :size="16" class="text-[var(--text-soft)]" aria-hidden="true" />
        </h1>
        <div class="ml-auto flex items-center gap-0.5">
          <button
            type="button"
            class="grid size-8 place-items-center rounded-lg text-[var(--text-secondary)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
            aria-label="回到本周"
            title="回到本周"
            @click="goToday"
          >
            <LayoutGrid :size="17" aria-hidden="true" />
          </button>
          <button
            type="button"
            class="grid size-8 place-items-center rounded-lg text-[var(--text-secondary)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
            aria-label="新建习惯"
            title="新建习惯"
            @click="openCreate"
          >
            <Plus :size="18" aria-hidden="true" />
          </button>
          <button
            type="button"
            class="grid size-8 place-items-center rounded-lg text-[var(--text-secondary)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
            aria-label="更多操作"
            aria-haspopup="menu"
            title="更多操作"
            @click="openHeaderMenu"
          >
            <Ellipsis :size="18" aria-hidden="true" />
          </button>
        </div>
      </header>

      <div class="px-4 pt-2">
        <div class="grid grid-cols-7 gap-1">
          <button
            v-for="day in weekDays"
            :key="day.date"
            type="button"
            :class="
              cn(
                'flex flex-col items-center gap-1 rounded-xl px-1 py-2 transition-colors',
                focusedDate === day.date
                  ? 'bg-[var(--accent-soft)]'
                  : 'hover:bg-[var(--fill)]'
              )
            "
            :aria-pressed="selectedDate === day.date"
            :aria-label="`${monthDayLabel(day.date)} ${WEEKDAY_LABELS[day.weekday]}`"
            @click="toggleDateFilter(day.date)"
          >
            <span class="text-[11px] leading-4 text-[var(--text-muted)]">
              {{ WEEKDAY_LABELS[day.weekday] }}
            </span>
            <span
              :class="
                cn(
                  'text-[13px] leading-4 font-semibold tabular-nums',
                  day.isToday || focusedDate === day.date
                    ? 'text-[var(--accent)]'
                    : 'text-[var(--text)]'
                )
              "
            >
              {{ day.day }}
            </span>
            <span
              :class="
                cn(
                  'grid size-8 place-items-center rounded-full transition-colors',
                  weekCircleClass(day.date)
                )
              "
              :title="weekCircleTitle(day)"
              aria-hidden="true"
            >
              <Check
                v-if="weekSummaries[day.date]?.status === 'complete'"
                :size="16"
                :stroke-width="3"
              />
              <span
                v-else-if="weekSummaries[day.date]?.status === 'partial'"
                class="size-1.5 rounded-full bg-[var(--accent)]"
              />
            </span>
          </button>
        </div>

        <div v-if="selectedDate" class="mt-2 flex items-center">
          <button
            type="button"
            class="inline-flex h-7 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-2 text-[11.5px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--fill-strong)]"
            :aria-label="`清除日期筛选 ${monthDayLabel(selectedDate)}`"
            @click="clearDateFilter"
          >
            <span>{{ monthDayLabel(selectedDate) }}</span>
            <X :size="12" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div class="mt-2 min-h-0 flex-1 overflow-y-auto px-4 pb-5">
        <ul v-if="workspace.habitItems.length > 0" class="m-0 flex list-none flex-col gap-2.5 p-0">
          <li v-for="habit in workspace.habitItems" :key="habit.id">
            <div
              role="button"
              tabindex="0"
              :class="
                cn(
                  'group flex cursor-pointer items-center gap-3 rounded-2xl border bg-[var(--panel)] px-3.5 py-3 transition-[border-color,box-shadow] duration-150',
                  selectedHabitId === habit.id
                    ? 'border-[var(--accent)] shadow-[0_0_0_1px_var(--accent)]'
                    : 'border-[var(--border)] hover:border-[var(--border-strong)]'
                )
              "
              :aria-pressed="selectedHabitId === habit.id"
              @click="selectHabit(habit)"
              @keydown.enter.prevent="selectHabit(habit)"
              @keydown.space.prevent="selectHabit(habit)"
            >
              <span
                class="grid size-10 shrink-0 place-items-center rounded-full text-[21px] leading-none"
                :style="{ background: HABIT_ICON_BACKGROUND }"
                aria-hidden="true"
              >
                {{ habit.icon }}
              </span>
              <div class="min-w-0 flex-1">
                <div class="flex min-w-0 items-center gap-1.5">
                  <span class="truncate text-[13.5px] leading-5 font-medium">{{ habit.title }}</span>
                  <span
                    v-if="habit.pausedAt"
                    class="shrink-0 rounded bg-[var(--fill)] px-1.5 text-[10px] leading-4 text-[var(--text-muted)]"
                  >
                    已暂停
                  </span>
                </div>
                <div class="mt-0.5 flex items-center gap-2 text-[11px] leading-4 text-[var(--text-muted)]">
                  <span class="inline-flex items-center gap-0.5" title="当前连续">
                    <Zap :size="11" class="text-[var(--accent)]" aria-hidden="true" />
                    {{ streakOf(habit) }}天
                  </span>
                  <span class="inline-flex items-center gap-0.5" title="累计打卡">
                    <Flame :size="11" class="text-[#f59e0b]" aria-hidden="true" />
                    {{ totalDoneOf(habit) }}天
                  </span>
                  <span
                    v-if="habit.reminderTime"
                    class="inline-flex items-center gap-0.5"
                    title="提醒时间"
                  >
                    <Clock :size="10" aria-hidden="true" />
                    {{ habit.reminderTime }}
                  </span>
                </div>
              </div>

              <div class="flex shrink-0 items-center gap-0.5">
                <button
                  v-for="date in rowDays(habit)"
                  :key="date"
                  type="button"
                  :disabled="circleDisabled(habit, date)"
                  :class="
                    cn(
                      'grid place-items-center rounded-full text-[9px] font-semibold transition-[transform,background-color,color] duration-150',
                      selectedDate ? 'size-[22px]' : 'size-4',
                      circleDisabled(habit, date)
                        ? 'cursor-default'
                        : 'hover:scale-110 cursor-pointer',
                      circleClass(habit, date)
                    )
                  "
                  :title="circleLabel(habit, date)"
                  :aria-label="circleLabel(habit, date)"
                  @click.stop="toggleDay(habit, date)"
                >
                  <Check
                    v-if="circleState(habit, date) === 'done'"
                    :size="selectedDate ? 13 : 10"
                    :stroke-width="3.2"
                    aria-hidden="true"
                  />
                  <span v-else-if="circleState(habit, date) === 'partial'">
                    {{ circleProgress(habit, date) }}
                  </span>
                </button>
                <button
                  type="button"
                  class="ml-0.5 grid size-6 place-items-center rounded-md text-[var(--text-muted)] opacity-0 transition-[opacity,background-color,color] group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[var(--fill)] hover:text-[var(--text)]"
                  :class="selectedHabitId === habit.id && 'opacity-100'"
                  :aria-label="`${habit.title} 更多操作`"
                  aria-haspopup="menu"
                  @click="openHabitMenu($event, habit)"
                >
                  <Ellipsis :size="14" aria-hidden="true" />
                </button>
              </div>
            </div>
          </li>
        </ul>

        <div
          v-else-if="!workspace.habitLoading"
          class="mt-10 flex flex-col items-center gap-2 rounded-2xl border border-dashed border-[var(--border-strong)] px-5 py-10 text-center"
        >
          <span
            class="grid size-12 place-items-center rounded-full text-[26px] leading-none"
            :style="{ background: HABIT_ICON_BACKGROUND }"
            aria-hidden="true"
          >
            🌱
          </span>
          <p class="m-0 text-[13px] font-medium text-[var(--text-secondary)]">还没有习惯</p>
          <p class="m-0 text-[12px] leading-5 text-[var(--text-muted)]">
            点击右上角 + 创建第一个习惯，开始每日打卡。
          </p>
        </div>
        <p
          v-else
          class="m-0 px-2 py-8 text-center text-[12px] text-[var(--text-muted)]"
        >
          正在加载习惯…
        </p>
      </div>
    </section>

    <section
      class="min-h-0 min-w-0 flex-1 overflow-y-auto bg-[var(--list-bg)]"
      aria-label="习惯统计"
    >
      <HabitStatsPanel
        v-if="selectedHabit"
        :habit="selectedHabit"
        :logs="selectedLogs"
        :today="todayDate"
        @menu="openHabitMenu($event, selectedHabit)"
        @toggle-day="toggleDayForSelected"
        @open-log="openJournalForLog(selectedHabit, $event)"
      />
      <div v-else class="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
        <div
          class="grid size-24 place-items-center rounded-full border border-dashed border-[var(--border-strong)] bg-[var(--panel)] text-[var(--text-soft)]"
          aria-hidden="true"
        >
          <Sparkles :size="34" :stroke-width="1.4" />
        </div>
        <p class="m-0 text-[13px] font-medium text-[var(--text-secondary)]">
          选择或创建一个习惯
        </p>
        <p class="m-0 max-w-[240px] text-[12px] leading-5 text-[var(--text-muted)]">
          这里会显示习惯的打卡统计、月历和打卡日志。
        </p>
        <button
          type="button"
          class="mt-1 inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-[12.5px] font-medium text-[var(--accent)] transition-colors hover:bg-[var(--accent-soft)]"
          @click="openCreate"
        >
          <Plus :size="14" aria-hidden="true" />
          新建习惯
        </button>
      </div>
    </section>

    <div
      v-if="menu"
      class="fixed inset-0 z-40"
      aria-hidden="true"
      @click="closeMenu"
      @contextmenu.prevent="closeMenu"
    />
    <div
      v-if="menu"
      class="fixed z-50 min-w-[152px] rounded-xl border border-[var(--border)] bg-[var(--panel-raised)] p-1 shadow-[var(--shadow-overlay)]"
      :style="menuStyle"
      role="menu"
    >
      <template v-if="menu.kind === 'header'">
        <button
          type="button"
          role="menuitem"
          class="flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-left text-[12.5px] text-[var(--text)] transition-colors hover:bg-[var(--fill)]"
          @click="closeMenu(); openCreate()"
        >
          <Plus :size="14" aria-hidden="true" />
          新建习惯
        </button>
        <button
          type="button"
          role="menuitem"
          class="flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-left text-[12.5px] text-[var(--text)] transition-colors hover:bg-[var(--fill)]"
          @click="closeMenu(); goToday()"
        >
          <LayoutGrid :size="14" aria-hidden="true" />
          回到本周
        </button>
      </template>
      <template v-else-if="menuTarget">
        <button
          type="button"
          role="menuitem"
          class="flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-left text-[12.5px] text-[var(--text)] transition-colors hover:bg-[var(--fill)]"
          @click="editFromMenu(menuTarget)"
        >
          <Pencil :size="14" aria-hidden="true" />
          编辑习惯
        </button>
        <button
          type="button"
          role="menuitem"
          class="flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-left text-[12.5px] text-[var(--text)] transition-colors hover:bg-[var(--fill)]"
          @click="pauseFromMenu(menuTarget)"
        >
          <component :is="menuTarget.pausedAt ? Play : Pause" :size="14" aria-hidden="true" />
          {{ menuTarget.pausedAt ? '继续习惯' : '暂停习惯' }}
        </button>
        <button
          type="button"
          role="menuitem"
          class="flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-left text-[12.5px] text-[var(--danger)] transition-colors hover:bg-[var(--danger-soft)]"
          @click="deleteFromMenu(menuTarget)"
        >
          <Trash :size="14" aria-hidden="true" />
          删除习惯
        </button>
      </template>
    </div>

    <HabitDialog
      :open="dialogOpen"
      :habit="editingHabit"
      :today="todayDate"
      :busy="workspace.habitSaving"
      :error="workspace.habitError"
      @close="closeDialog"
      @save="saveHabit"
    />

    <HabitLogDialog
      :open="journal !== null"
      :habit="journalHabit"
      :date="journal?.date ?? todayDate"
      :today="todayDate"
      :initial-note="journal?.note ?? ''"
      :initial-mood="journal?.mood ?? null"
      :busy="workspace.habitSaving"
      @close="closeJournal"
      @confirm="confirmJournal"
      @disable="disableJournal"
    />

    <ConfirmDialog
      :open="deletingHabit !== null"
      :title="`删除「${deletingHabit?.title ?? '习惯'}」`"
      message="删除后无法恢复，这个习惯的打卡记录也会一并移除。"
      confirm-label="删除"
      @confirm="confirmDelete"
      @cancel="deletingHabit = null"
    />
  </div>
</template>

<style scoped>
.habit-hatch {
  border: 1px solid var(--border);
  background-color: var(--fill);
  background-image: repeating-linear-gradient(
    45deg,
    color-mix(in srgb, var(--text) 10%, transparent) 0 2px,
    transparent 2px 6px
  );
}
</style>