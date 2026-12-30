<script setup lang="ts">
import { Bell, Clock3, X } from '@lucide/vue'
import { computed, nextTick, ref } from 'vue'
import { cn } from '../../shared/lib/cn'
import { useAnchoredPanel } from '../../shared/lib/use-anchored-panel'

const props = withDefaults(
  defineProps<{
    modelValue: string
    ariaLabel?: string
    placeholder?: string
    disabled?: boolean
    variant?: 'field' | 'chip' | 'icon'
    container?: HTMLElement | null
  }>(),
  {
    ariaLabel: '选择时间',
    placeholder: '选择时间',
    disabled: false,
    variant: 'field',
    container: null
  }
)

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const trigger = ref<HTMLButtonElement | null>(null)
const panel = ref<HTMLElement | null>(null)
const hourList = ref<HTMLElement | null>(null)
const minuteList = ref<HTMLElement | null>(null)
const { open, style, show, close } = useAnchoredPanel(trigger, panel, {
  minWidth: 216,
  maxHeight: 300
})

const hours = Array.from({ length: 24 }, (_, index) => pad(index))
const minutes = Array.from({ length: 60 }, (_, index) => pad(index))

const parts = computed(() => {
  if (props.modelValue === '') return { hour: new Date().getHours(), minute: 0 }
  const [hour = Number.NaN, minute = Number.NaN] = props.modelValue.split(':').map(Number)
  return {
    hour: Number.isInteger(hour) ? hour : new Date().getHours(),
    minute: Number.isInteger(minute) ? minute : 0
  }
})

const selectedHour = computed(() => parts.value.hour)
const selectedMinute = computed(() => parts.value.minute)
const display = computed(() =>
  props.modelValue === '' ? '' : `${pad(selectedHour.value)}:${pad(selectedMinute.value)}`
)
const iconTone = computed(() =>
  props.modelValue !== ''
    ? 'text-[var(--accent)] hover:bg-[var(--accent-soft)]'
    : 'text-[var(--text-soft)] hover:bg-[var(--fill)] hover:text-[var(--text-secondary)]'
)

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

async function openPanel(): Promise<void> {
  if (props.disabled) return
  await show()
  await nextTick()
  if (hourList.value) hourList.value.scrollTop = Math.max(0, (selectedHour.value - 2) * 28)
  if (minuteList.value) minuteList.value.scrollTop = Math.max(0, (selectedMinute.value - 2) * 28)
  panel.value?.focus()
}

async function togglePanel(): Promise<void> {
  if (open.value) {
    close()
    return
  }
  await openPanel()
}

function pickHour(hour: number): void {
  emit('update:modelValue', `${pad(hour)}:${pad(selectedMinute.value)}`)
}

function pickMinute(minute: number): void {
  emit('update:modelValue', `${pad(selectedHour.value)}:${pad(minute)}`)
  close()
  trigger.value?.focus()
}

function clear(): void {
  emit('update:modelValue', '')
  close()
}

function pickNow(): void {
  const now = new Date()
  emit('update:modelValue', `${pad(now.getHours())}:${pad(now.getMinutes())}`)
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
        variant === 'icon' && 'inline-flex',
        variant === 'chip' &&
          cn(
            'inline-flex items-center rounded-full border text-[11px] transition-colors',
            props.modelValue !== ''
              ? 'border-[var(--border)] bg-[var(--fill)] text-[var(--text-secondary)]'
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
            : variant === 'icon'
              ? cn('grid size-5 place-items-center rounded-md transition-colors', iconTone)
              : 'flex h-[var(--row)] w-full rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 text-[length:var(--font-ui)] shadow-[var(--shadow-xs)] hover:border-[var(--border-strong)] hover:bg-[var(--panel-raised)] focus:border-[var(--accent)] focus:shadow-[0_0_0_3px_var(--accent-soft)]'
        )
      "
      :aria-label="ariaLabel"
      :title="display || placeholder"
      :aria-expanded="open"
      aria-haspopup="dialog"
      :disabled="disabled"
      @click="togglePanel"
      @keydown.enter.prevent="togglePanel"
      @keydown.space.prevent="togglePanel"
    >
      <Bell
        v-if="variant === 'chip' || variant === 'icon'"
        :size="12"
        :fill="props.modelValue !== '' ? 'currentColor' : 'none'"
        class="shrink-0 text-current"
        aria-hidden="true"
      />
      <Clock3
        v-else
        :size="14"
        class="shrink-0 text-[var(--text-muted)]"
        aria-hidden="true"
      />
      <span
        v-if="variant !== 'icon'"
        class="min-w-0 flex-1 truncate tabular-nums"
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
      class="mr-0.5 grid size-5 shrink-0 place-items-center rounded-full text-current opacity-70 transition-[opacity,background-color] hover:bg-[var(--fill-strong)] hover:opacity-100"
      aria-label="清除提醒"
      @click.stop="clear"
    >
      <X :size="10" aria-hidden="true" />
    </button>

    <Teleport :to="props.container ?? 'body'">
      <div
        v-if="open"
        ref="panel"
        :style="style"
        class="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--panel-raised)] shadow-[var(--shadow-overlay)] outline-none"
        data-anchored-nested
        role="dialog"
        tabindex="-1"
        :aria-label="ariaLabel"
        @keydown="onPanelKeydown"
      >
        <div class="flex items-center justify-between border-b border-[var(--border)] px-3 py-2">
          <span class="text-[11px] font-medium text-[var(--text-muted)]">选择时间</span>
          <div class="flex items-center gap-1">
            <button
              v-if="modelValue !== ''"
              type="button"
              class="rounded-md px-1.5 py-0.5 text-[10.5px] text-[var(--text-muted)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
              @click="clear"
            >
              清除
            </button>
            <button
              type="button"
              class="rounded-md px-1.5 py-0.5 text-[10.5px] text-[var(--accent)] transition-colors hover:bg-[var(--accent-soft)]"
              @click="pickNow"
            >
              此刻
            </button>
          </div>
        </div>
        <div class="grid grid-cols-2 gap-px bg-[var(--border)]">
          <div class="bg-[var(--panel-raised)]">
            <div class="px-2 py-1 text-center text-[10px] font-medium text-[var(--text-soft)]">
              小时
            </div>
            <div
              ref="hourList"
              class="max-h-[190px] overflow-y-auto px-1 pb-1 [&::-webkit-scrollbar]:hidden"
              :style="{ scrollbarWidth: 'none' }"
            >
              <button
                v-for="hour in hours"
                :key="'h' + hour"
                type="button"
                class="flex h-7 w-full items-center justify-center rounded-md text-[11.5px] tabular-nums transition-colors"
                :class="
                  cn(
                    Number(hour) === selectedHour
                      ? 'bg-[var(--accent)] font-semibold text-[var(--accent-fg)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--fill)] hover:text-[var(--text)]'
                  )
                "
                @click="pickHour(Number(hour))"
              >
                {{ hour }}
              </button>
            </div>
          </div>
          <div class="bg-[var(--panel-raised)]">
            <div class="px-2 py-1 text-center text-[10px] font-medium text-[var(--text-soft)]">
              分钟
            </div>
            <div
              ref="minuteList"
              class="max-h-[190px] overflow-y-auto px-1 pb-1 [&::-webkit-scrollbar]:hidden"
              :style="{ scrollbarWidth: 'none' }"
            >
              <button
                v-for="minute in minutes"
                :key="'m' + minute"
                type="button"
                class="flex h-7 w-full items-center justify-center rounded-md text-[11.5px] tabular-nums transition-colors"
                :class="
                  cn(
                    Number(minute) === selectedMinute
                      ? 'bg-[var(--accent)] font-semibold text-[var(--accent-fg)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--fill)] hover:text-[var(--text)]'
                  )
                "
                @click="pickMinute(Number(minute))"
              >
                {{ minute }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>
