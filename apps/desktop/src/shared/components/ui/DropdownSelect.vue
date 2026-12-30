<script setup lang="ts">
import { Check, ChevronDown, Inbox } from '@lucide/vue'
import { computed, nextTick, ref } from 'vue'
import { cn } from '../../lib/cn'
import { useAnchoredPanel } from '../../lib/use-anchored-panel'

export interface DropdownOption {
  value: string
  label: string
  swatch?: string | null
}

const props = withDefaults(
  defineProps<{
    modelValue: string
    options: DropdownOption[]
    ariaLabel?: string
    placeholder?: string
    disabled?: boolean
    variant?: 'field' | 'chip'
    leadingIcon?: 'none' | 'inbox'
    container?: HTMLElement | null
  }>(),
  {
    ariaLabel: '选择',
    placeholder: '请选择',
    disabled: false,
    variant: 'field',
    leadingIcon: 'none',
    container: null
  }
)

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const trigger = ref<HTMLButtonElement | null>(null)
const panel = ref<HTMLElement | null>(null)
const { open, style, show, toggle, close } = useAnchoredPanel(trigger, panel, { minWidth: 180 })
const activeIndex = ref(0)

const selected = computed(
  () => props.options.find((option) => option.value === props.modelValue) ?? null
)

async function openPanel(): Promise<void> {
  if (props.disabled) return
  activeIndex.value = Math.max(
    0,
    props.options.findIndex((option) => option.value === props.modelValue)
  )
  await show()
  await nextTick()
  panel.value?.focus()
}

function choose(option: DropdownOption): void {
  emit('update:modelValue', option.value)
  close()
  trigger.value?.focus()
}

function move(delta: number): void {
  if (props.options.length === 0) return
  activeIndex.value = (activeIndex.value + delta + props.options.length) % props.options.length
}

function onTriggerKeydown(event: KeyboardEvent): void {
  if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    void openPanel()
  }
}

function onPanelKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    close()
    trigger.value?.focus()
    return
  }
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    move(1)
    return
  }
  if (event.key === 'ArrowUp') {
    event.preventDefault()
    move(-1)
    return
  }
  if (event.key === 'Enter') {
    event.preventDefault()
    const option = props.options[activeIndex.value]
    if (option) choose(option)
  }
}

defineExpose({ close })
</script>

<template>
  <div :class="cn('relative min-w-0', variant === 'chip' && 'inline-flex')">
    <button
      ref="trigger"
      type="button"
      :class="
        cn(
          'min-w-0 items-center gap-1.5 text-left transition-[border-color,box-shadow,background-color] focus:outline-none disabled:cursor-not-allowed disabled:opacity-50',
          variant === 'chip'
            ? 'inline-flex h-7 w-auto rounded-full border border-[var(--border)] bg-[var(--panel)] px-2.5 text-[11px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--fill)] focus:border-[var(--accent)]'
            : 'flex h-[var(--row)] w-full rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 text-[length:var(--font-ui)] text-[var(--text)] shadow-[var(--shadow-xs)] hover:border-[var(--border-strong)] hover:bg-[var(--panel-raised)] focus:border-[var(--accent)] focus:shadow-[0_0_0_3px_var(--accent-soft)]'
        )
      "
      :aria-label="ariaLabel"
      :aria-expanded="open"
      aria-haspopup="listbox"
      :disabled="disabled"
      @click="toggle"
      @keydown="onTriggerKeydown"
    >
      <Inbox
        v-if="leadingIcon === 'inbox' && !selected?.swatch"
        :size="12"
        class="shrink-0 text-current"
        aria-hidden="true"
      />
      <span
        v-else-if="selected?.swatch"
        class="size-2.5 shrink-0 rounded-full"
        :style="{ backgroundColor: selected.swatch }"
        aria-hidden="true"
      />
      <span class="min-w-0 flex-1 truncate" :class="cn(!selected && 'text-[var(--text-muted)]')">
        {{ selected?.label ?? placeholder }}
      </span>
      <ChevronDown
        :size="variant === 'chip' ? 11 : 14"
        class="shrink-0 text-[var(--text-soft)] transition-transform duration-150"
        :class="cn(open && 'rotate-180')"
        aria-hidden="true"
      />
    </button>

    <Teleport :to="props.container ?? 'body'">
      <div
        v-if="open"
        ref="panel"
        :style="style"
        class="max-h-[260px] overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--panel-raised)] p-1 shadow-[var(--shadow-overlay)] outline-none"
        role="listbox"
        tabindex="-1"
        :aria-label="ariaLabel"
        @keydown="onPanelKeydown"
      >
        <button
          v-for="(option, index) in options"
          :key="option.value"
          type="button"
          class="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] transition-colors"
          :class="
            cn(
              'text-[var(--text-secondary)]',
              index === activeIndex && 'bg-[var(--fill)] text-[var(--text)]'
            )
          "
          role="option"
          :aria-selected="option.value === modelValue"
          @mouseenter="activeIndex = index"
          @click="choose(option)"
        >
          <span
            v-if="option.swatch"
            class="size-2.5 shrink-0 rounded-full"
            :style="{ backgroundColor: option.swatch }"
            aria-hidden="true"
          />
          <span class="min-w-0 flex-1 truncate">{{ option.label }}</span>
          <Check
            v-if="option.value === modelValue"
            :size="13"
            class="shrink-0 text-[var(--accent)]"
            aria-hidden="true"
          />
        </button>
      </div>
    </Teleport>
  </div>
</template>
