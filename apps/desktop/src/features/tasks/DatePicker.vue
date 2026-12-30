<script setup lang="ts">
import { CalendarDays, ChevronLeft, ChevronRight, X } from '@lucide/vue'
import { computed, nextTick, ref } from 'vue'
import { cn } from '../../shared/lib/cn'
import { useAnchoredPanel } from '../../shared/lib/use-anchored-panel'
import { addCalendarDays, localDateInZone } from '../../task-views'

const props = withDefaults(
  defineProps<{
    modelValue: string
    ariaLabel?: string
    placeholder?: string
    disabled?: boolean
    variant?: 'field' | 'chip'
    container?: HTMLElement | null
  }>(),
  {
    ariaLabel: '选择日期',
    placeholder: '选择日期',
    disabled: false,
    variant: 'field',
    container: null
  }
)

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
const today = localDateInZone(new Date(), timeZone)
const weekdayLabels = ['一', '二', '三', '四', '五', '六', '日']
const trigger = ref<HTMLButtonElement | null>(null)
const panel = ref<HTMLElement | null>(null)
const { open, style, show, toggle, close } = useAnchoredPanel(trigger, panel, {
  minWidth: 264,
  maxHeight: 360
})
const cursor = ref(new Date())

const monthLabel = computed(() =>
  new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long' }).format(cursor.value)
)

const display = computed(() => {
  if (props.modelValue === '') return ''
  if (props.modelValue === today) return '今天'
  if (props.modelValue === addCalendarDays(today, 1)) return '明天'
  const [year = 0, month = 0, day = 0] = props.modelValue.split('-').map(Number)
  if (!year || !month || !day) return props.modelValue
  return `${year}年${month}月${day}日`
})

const cells = computed(() => {
  const first = new Date(cursor.value.getFullYear(), cursor.value.getMonth(), 1)
  const offset = (first.getDay() + 6) % 7
  const start = new Date(first.getFullYear(), first.getMonth(), 1 - offset)
  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index)
    const iso = isoDate(date)
    return {
      iso,
      day: date.getDate(),
      inMonth: date.getMonth() === first.getMonth(),
      isToday: iso === today,
      selected: iso === props.modelValue
    }
  })
})

function isoDate(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function syncCursor(): void {
  if (props.modelValue !== '') {
    const [year = 0, month = 0, day = 0] = props.modelValue.split('-').map(Number)
    if (year && month && day) {
      cursor.value = new Date(year, month - 1, day)
      return
    }
  }
  const [year = 0, month = 0, day = 0] = today.split('-').map(Number)
  cursor.value = new Date(year, month - 1, day)
}

async function openPanel(): Promise<void> {
  if (props.disabled) return
  syncCursor()
  await show()
  await nextTick()
  panel.value?.focus()
}

function shiftMonth(delta: number): void {
  const current = cursor.value
  cursor.value = new Date(current.getFullYear(), current.getMonth() + delta, 1)
}

function pick(value: string): void {
  emit('update:modelValue', value)
  close()
  trigger.value?.focus()
}

function clear(): void {
  emit('update:modelValue', '')
  close()
  trigger.value?.focus()
}

function onPanelKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    close()
    trigger.value?.focus()
  }
}

defineExpose({ close })
</script>

<template>
  <div
    :class="
      cn(
        'relative min-w-0',
        variant === 'chip' &&
          cn(
            'inline-flex items-center rounded-full border text-[11px] transition-colors',
            props.modelValue !== ''
              ? 'border-transparent bg-[color-mix(in_srgb,var(--success)_14%,transparent)] text-[var(--success)]'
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
      aria-haspopup="dialog"
      :disabled="disabled"
      @click="toggle"
      @keydown.enter.prevent="openPanel"
      @keydown.space.prevent="openPanel"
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
              : props.modelValue === ''
                ? 'text-[var(--text-muted)]'
                : 'text-[var(--text)]'
          )
        "
      >
        {{ display || placeholder }}
      </span>
    </button>
    <button
      v-if="variant === 'chip' && props.modelValue !== ''"
      type="button"
      class="mr-0.5 grid size-5 shrink-0 place-items-center rounded-full text-current opacity-70 transition-[opacity,background-color] hover:bg-[color-mix(in_srgb,var(--success)_20%,transparent)] hover:opacity-100"
      aria-label="清除日期"
      @click.stop="clear"
    >
      <X :size="10" aria-hidden="true" />
    </button>

    <Teleport :to="props.container ?? 'body'">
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
                cell.selected
                  ? 'bg-[var(--accent)] font-semibold text-[var(--accent-fg)] shadow-[var(--shadow-xs)]'
                  : cell.isToday
                    ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent)] hover:bg-[var(--accent-soft)]'
                    : cell.inMonth
                      ? 'text-[var(--text-secondary)] hover:bg-[var(--fill)] hover:text-[var(--text)]'
                      : 'text-[var(--text-soft)] hover:bg-[var(--fill)]'
              )
            "
            :aria-label="cell.iso"
            :aria-current="cell.isToday ? 'date' : undefined"
            @click="pick(cell.iso)"
          >
            {{ cell.day }}
          </button>
        </div>

        <div class="mt-2 flex items-center gap-1 border-t border-[var(--border)] pt-1.5">
          <button
            type="button"
            class="rounded-md px-2 py-1 text-[11px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
            @click="pick(today)"
          >
            今天
          </button>
          <button
            type="button"
            class="rounded-md px-2 py-1 text-[11px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
            @click="pick(addCalendarDays(today, 1))"
          >
            明天
          </button>
          <button
            v-if="props.modelValue !== ''"
            type="button"
            class="ml-auto rounded-md px-2 py-1 text-[11px] text-[var(--text-muted)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--danger)]"
            @click="clear"
          >
            清除
          </button>
        </div>
      </div>
    </Teleport>
  </div>
</template>
