<script setup lang="ts">
import { Pencil, Plus, X } from '@lucide/vue'
import { onClickOutside } from '@vueuse/core'
import { computed, nextTick, ref, watch } from 'vue'
import type { Habit } from '../../shared/api'
import Button from '../../shared/components/ui/Button.vue'
import DropdownSelect from '../../shared/components/ui/DropdownSelect.vue'
import Input from '../../shared/components/ui/Input.vue'
import { cn } from '../../shared/lib/cn'
import DatePicker from '../tasks/DatePicker.vue'
import TimePicker from '../tasks/TimePicker.vue'
import {
  draftFromHabit,
  emptyDraft,
  isValidTime,
  type HabitDraft,
  type HabitDraftSchedule
} from '../../habits'

const HABIT_ICONS = [
  '😊', '😴', '🌅', '⏰', '🏃', '🚶', '🧘', '🏋️', '🚴', '🏊',
  '💧', '🥗', '🍎', '☕', '📚', '✍️', '🧠', '💻', '🎸', '🎨',
  '🎯', '🧹', '🛏️', '💊', '🧴', '☀️', '🌙', '🌱', '🐶', '🐱',
  '🙏', '📖', '📝', '🎵', '🚭', '📵', '💰', '🧳', '🍳', '🧺'
] as const

const WEEKDAY_OPTIONS = [
  { value: 1, label: '一' },
  { value: 2, label: '二' },
  { value: 3, label: '三' },
  { value: 4, label: '四' },
  { value: 5, label: '五' },
  { value: 6, label: '六' },
  { value: 7, label: '日' }
] as const

type DurationChoice = 'forever' | '7' | '15' | '30' | '60' | '100' | '365' | 'custom'
const DURATION_VALUES = ['7', '15', '30', '60', '100', '365'] as const

const SCHEDULE_OPTIONS = [
  { value: 'daily', label: '每天' },
  { value: 'weekly', label: '每周' }
]
const GOAL_OPTIONS = [
  { value: 'once', label: '当天完成' },
  { value: 'quantity', label: '按量统计' }
]
const DURATION_OPTIONS = [
  { value: 'forever', label: '永远' },
  { value: '7', label: '7天' },
  { value: '15', label: '15天' },
  { value: '30', label: '30天' },
  { value: '60', label: '60天' },
  { value: '100', label: '100天' },
  { value: '365', label: '365天' },
  { value: 'custom', label: '自定义' }
]

const props = withDefaults(
  defineProps<{
    open: boolean
    habit?: Habit | null
    today: string
    busy?: boolean
    error?: string | null
  }>(),
  { habit: null, busy: false, error: null }
)

const emit = defineEmits<{
  close: []
  save: [draft: HabitDraft]
}>()

const dialog = ref<HTMLDialogElement | null>(null)
const titleInput = ref<{ focus: () => void } | null>(null)
const scheduleSelect = ref<{ close?: () => void } | null>(null)
const goalSelect = ref<{ close?: () => void } | null>(null)
const durationSelect = ref<{ close?: () => void } | null>(null)
const startDatePicker = ref<{ close?: () => void } | null>(null)
const reminderTimePicker = ref<{ close?: () => void } | null>(null)
const iconPicker = ref<HTMLElement | null>(null)
const iconOpen = ref(false)
const icon = ref('😊')
const title = ref('')
const scheduleType = ref<HabitDraftSchedule>('daily')
const weekdays = ref<number[]>([1, 2, 3, 4, 5])
const goalType = ref<'once' | 'quantity'>('once')
const targetInput = ref('3')
const startDate = ref('')
const durationChoice = ref<DurationChoice>('forever')
const customDaysInput = ref('30')
const reminderTime = ref<string | null>(null)
const autoLog = ref(true)
const localError = ref<string | null>(null)

const heading = computed(() => (props.habit ? '编辑习惯' : '创建习惯'))
const scheduleModel = computed({
  get: () => scheduleType.value,
  set: (value: string) => {
    scheduleType.value = value === 'weekly' ? 'weekly' : 'daily'
  }
})
const goalModel = computed({
  get: () => goalType.value,
  set: (value: string) => {
    goalType.value = value === 'quantity' ? 'quantity' : 'once'
  }
})
const durationModel = computed({
  get: () => durationChoice.value,
  set: (value: string) => {
    durationChoice.value = value as DurationChoice
  }
})

const errorText = computed(() => {
  if (localError.value) return localError.value
  switch (props.error) {
    case 'INVALID_HABIT':
      return '请检查习惯内容、频率、目标和开始日期。'
    case 'HABIT_CREATE_FAILED':
    case 'HABIT_UPDATE_FAILED':
      return '习惯没有保存成功，请再试一次。'
    default:
      return ''
  }
})

onClickOutside(iconPicker, () => {
  iconOpen.value = false
})

function closePickers(): void {
  scheduleSelect.value?.close?.()
  goalSelect.value?.close?.()
  durationSelect.value?.close?.()
  startDatePicker.value?.close?.()
  reminderTimePicker.value?.close?.()
}

function initialize(): void {
  const draft = props.habit ? draftFromHabit(props.habit) : emptyDraft(props.today)
  icon.value = draft.icon
  title.value = draft.title
  scheduleType.value = draft.scheduleType
  weekdays.value = draft.weekdays.length > 0 ? [...draft.weekdays] : [1, 2, 3, 4, 5]
  goalType.value = draft.goalType
  targetInput.value = String(draft.goalType === 'quantity' ? Math.max(1, draft.targetQuantity) : 3)
  startDate.value = draft.startDate
  const days = draft.durationDays
  if (days === null) {
    durationChoice.value = 'forever'
    customDaysInput.value = '30'
  } else if ((DURATION_VALUES as readonly string[]).includes(String(days))) {
    durationChoice.value = String(days) as DurationChoice
    customDaysInput.value = String(days)
  } else {
    durationChoice.value = 'custom'
    customDaysInput.value = String(days)
  }
  reminderTime.value = draft.reminderTime
  autoLog.value = draft.autoLog
  iconOpen.value = false
  localError.value = null
}

watch(
  () => props.open,
  async (open) => {
    await nextTick()
    if (!dialog.value) return
    if (open) {
      closePickers()
      initialize()
      if (!dialog.value.open) dialog.value.showModal()
      await nextTick()
      titleInput.value?.focus()
    } else {
      closePickers()
      if (dialog.value.open) dialog.value.close()
      iconOpen.value = false
    }
  },
  { immediate: true }
)

function onCancel(event: Event): void {
  event.preventDefault()
  emit('close')
}

function toggleWeekday(value: number): void {
  const selected = weekdays.value.includes(value)
  weekdays.value = selected
    ? weekdays.value.filter((day) => day !== value)
    : [...weekdays.value, value].sort((a, b) => a - b)
}

function addReminder(): void {
  reminderTime.value = '20:00'
}

function submit(): void {
  if (props.busy) return
  localError.value = null
  const trimmed = title.value.trim()
  if (trimmed.length === 0) {
    localError.value = '请输入习惯内容。'
    return
  }
  if (scheduleType.value === 'weekly' && weekdays.value.length === 0) {
    localError.value = '每周频率至少选择一天。'
    return
  }
  let targetQuantity = 1
  if (goalType.value === 'quantity') {
    const parsed = Number(targetInput.value)
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 1000) {
      localError.value = '按量统计需要填写 1–1000 的整数次数。'
      return
    }
    targetQuantity = parsed
  }
  let durationDays: number | null = null
  if (durationChoice.value === 'custom') {
    const parsed = Number(customDaysInput.value)
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 3650) {
      localError.value = '坚持天数需要填写 1–3650 的整数天。'
      return
    }
    durationDays = parsed
  } else if (durationChoice.value !== 'forever') {
    durationDays = Number(durationChoice.value)
  }
  if (!startDate.value) {
    localError.value = '请选择开始日期。'
    return
  }
  if (reminderTime.value !== null && !isValidTime(reminderTime.value)) {
    localError.value = '提醒时间格式不正确。'
    return
  }
  emit('save', {
    title: trimmed,
    icon: icon.value,
    scheduleType: scheduleType.value,
    weekdays: scheduleType.value === 'weekly' ? [...weekdays.value] : [],
    goalType: goalType.value,
    targetQuantity,
    startDate: startDate.value,
    durationDays,
    reminderTime: reminderTime.value,
    autoLog: autoLog.value
  })
}
</script>

<template>
  <dialog
    ref="dialog"
    class="m-auto w-[min(480px,calc(100vw-2rem))] rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-0 text-[var(--text)] shadow-[var(--shadow-overlay)] backdrop:bg-black/35 backdrop:backdrop-blur-[2px]"
    aria-modal="true"
    aria-labelledby="habit-dialog-title"
    @cancel="onCancel"
    @close="emit('close')"
  >
    <form class="grid gap-4 p-5" novalidate @submit.prevent="submit">
      <div class="flex items-start justify-between gap-3">
        <h2 id="habit-dialog-title" class="m-0 text-[15px] font-semibold tracking-[-0.01em]">
          {{ heading }}
        </h2>
        <button
          type="button"
          class="grid size-7 shrink-0 place-items-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
          aria-label="关闭"
          @click="emit('close')"
        >
          <X :size="16" aria-hidden="true" />
        </button>
      </div>

      <div class="flex items-start gap-3">
        <div ref="iconPicker" class="relative shrink-0 pt-0.5">
          <button
            type="button"
            class="relative grid size-11 place-items-center rounded-full bg-[linear-gradient(135deg,#fef3c7,#bbf7d0)] text-[24px] leading-none shadow-[var(--shadow-xs)] transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--panel)]"
            aria-label="选择习惯图标"
            aria-haspopup="dialog"
            :aria-expanded="iconOpen"
            @click="iconOpen = !iconOpen"
          >
            <span aria-hidden="true">{{ icon }}</span>
            <span
              class="absolute -right-0.5 -bottom-0.5 grid size-[18px] place-items-center rounded-full bg-[var(--panel)] text-[var(--text-muted)] shadow-[var(--shadow-xs)]"
              aria-hidden="true"
            >
              <Pencil :size="9" />
            </span>
          </button>

          <div
            v-if="iconOpen"
            class="absolute top-full left-0 z-30 mt-1.5 w-[268px] rounded-xl border border-[var(--border)] bg-[var(--panel-raised)] p-2 shadow-[var(--shadow-overlay)]"
            role="dialog"
            aria-label="选择习惯图标"
          >
            <div class="grid grid-cols-8 gap-1">
              <button
                v-for="emoji in HABIT_ICONS"
                :key="emoji"
                type="button"
                :class="
                  cn(
                    'grid size-7 place-items-center rounded-lg text-[17px] leading-none transition-colors hover:bg-[var(--fill)]',
                    icon === emoji && 'bg-[var(--accent-soft)] shadow-[0_0_0_1px_var(--accent)]'
                  )
                "
                :aria-label="`图标 ${emoji}`"
                :aria-pressed="icon === emoji"
                @click="icon = emoji; iconOpen = false"
              >
                <span aria-hidden="true">{{ emoji }}</span>
              </button>
            </div>
          </div>
        </div>

        <div class="min-w-0 flex-1">
          <label class="sr-only" for="habit-title">习惯内容</label>
          <Input
            id="habit-title"
            ref="titleInput"
            v-model="title"
            type="text"
            maxlength="200"
            placeholder="习惯内容，例如：每天早起"
            autocomplete="off"
          />
        </div>
      </div>

      <div class="grid grid-cols-[60px_minmax(0,1fr)] items-start gap-x-3 gap-y-3">
        <span class="pt-2 text-[12px] text-[var(--text-muted)]">频率</span>
        <div class="min-w-0">
          <DropdownSelect
            ref="scheduleSelect"
            v-model="scheduleModel"
            :options="SCHEDULE_OPTIONS"
            :container="dialog"
            class="w-full"
            aria-label="频率"
          />
          <div v-if="scheduleType === 'weekly'" class="mt-2 flex gap-1" role="group" aria-label="每周打卡日">
            <button
              v-for="day in WEEKDAY_OPTIONS"
              :key="day.value"
              type="button"
              :aria-pressed="weekdays.includes(day.value)"
              :class="
                cn(
                  'h-7 flex-1 rounded-md text-[11.5px] font-medium transition-colors',
                  weekdays.includes(day.value)
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                    : 'bg-[var(--fill)] text-[var(--text-secondary)] hover:bg-[var(--fill-strong)]'
                )
              "
              @click="toggleWeekday(day.value)"
            >
              {{ day.label }}
            </button>
          </div>
        </div>

        <span class="pt-2 text-[12px] text-[var(--text-muted)]">目标</span>
        <div class="min-w-0">
          <DropdownSelect
            ref="goalSelect"
            v-model="goalModel"
            :options="GOAL_OPTIONS"
            :container="dialog"
            class="w-full"
            aria-label="目标"
          />
          <div
            v-if="goalType === 'quantity'"
            class="mt-2 flex items-center gap-2 text-[12px] text-[var(--text-secondary)]"
          >
            <span>每天</span>
            <Input
              v-model="targetInput"
              type="number"
              min="1"
              max="1000"
              inputmode="numeric"
              class="h-8 w-20 text-center"
              aria-label="每天次数"
            />
            <span>次</span>
          </div>
        </div>

        <span class="pt-2 text-[12px] text-[var(--text-muted)]">开始日期</span>
        <div class="min-w-0">
          <DatePicker
            ref="startDatePicker"
            v-model="startDate"
            :container="dialog"
            class="w-full"
            aria-label="开始日期"
          />
        </div>

        <span class="pt-2 text-[12px] text-[var(--text-muted)]">坚持天数</span>
        <div class="min-w-0">
          <DropdownSelect
            ref="durationSelect"
            v-model="durationModel"
            :options="DURATION_OPTIONS"
            :container="dialog"
            class="w-full"
            aria-label="坚持天数"
          />
          <div
            v-if="durationChoice === 'custom'"
            class="mt-2 flex items-center gap-2 text-[12px] text-[var(--text-secondary)]"
          >
            <span>共</span>
            <Input
              v-model="customDaysInput"
              type="number"
              min="1"
              max="3650"
              inputmode="numeric"
              class="h-8 w-20 text-center"
              aria-label="自定义天数"
            />
            <span>天</span>
          </div>
        </div>

        <span class="pt-2 text-[12px] text-[var(--text-muted)]">提醒</span>
        <div class="flex min-w-0 items-center gap-2">
          <template v-if="reminderTime === null">
            <button
              type="button"
              class="grid h-[var(--row)] w-[72px] place-items-center rounded-lg border border-[var(--border)] bg-[var(--panel)] text-[var(--text-muted)] shadow-[var(--shadow-xs)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)]"
              aria-label="添加提醒"
              title="添加提醒"
              @click="addReminder"
            >
              <Plus :size="15" aria-hidden="true" />
            </button>
          </template>
          <template v-else>
            <TimePicker
              ref="reminderTimePicker"
              :model-value="reminderTime ?? ''"
              :container="dialog"
              class="w-36"
              aria-label="提醒时间"
              @update:model-value="reminderTime = $event === '' ? null : $event"
            />
            <button
              type="button"
              class="grid size-7 place-items-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
              aria-label="清除提醒"
              title="清除提醒"
              @click="reminderTime = null"
            >
              <X :size="14" aria-hidden="true" />
            </button>
          </template>
        </div>
      </div>

      <label class="flex cursor-pointer items-center gap-2 text-[12.5px] text-[var(--text-secondary)]">
        <input
          v-model="autoLog"
          type="checkbox"
          class="size-3.5 accent-[var(--accent)]"
        />
        完成时自动显示打卡日志
      </label>

      <p
        v-if="errorText"
        class="m-0 rounded-lg bg-[var(--danger-soft)] px-3 py-2 text-[12px] leading-5 text-[var(--danger)]"
        role="alert"
      >
        {{ errorText }}
      </p>

      <div class="flex justify-end gap-2.5 pt-1">
        <Button type="submit" class="h-8 w-[92px] px-0 text-[12.5px]" :disabled="busy">
          保存
        </Button>
        <Button
          variant="secondary"
          class="h-8 w-[84px] px-0 text-[12.5px]"
          :disabled="busy"
          @click="emit('close')"
        >
          取消
        </Button>
      </div>
    </form>
  </dialog>
</template>