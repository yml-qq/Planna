<script setup lang="ts">
import { Flag } from '@lucide/vue'
import { computed, nextTick, ref } from 'vue'
import { cn } from '../../shared/lib/cn'
import { useAnchoredPanel } from '../../shared/lib/use-anchored-panel'
import PriorityPicker from './PriorityPicker.vue'

const props = defineProps<{
  modelValue: number
}>()

const emit = defineEmits<{
  'update:modelValue': [value: number]
}>()

const trigger = ref<HTMLButtonElement | null>(null)
const panel = ref<HTMLElement | null>(null)
const { open, style, show, toggle, close } = useAnchoredPanel(trigger, panel, {
  minWidth: 250,
  maxHeight: 220
})

const label = computed(() => {
  if (props.modelValue === 4) return '紧急'
  if (props.modelValue === 3) return '高'
  if (props.modelValue === 2) return '中'
  if (props.modelValue === 1) return '低'
  return '优先级'
})

const tone = computed(() => {
  if (props.modelValue === 4) return 'text-[var(--priority-urgent)]'
  if (props.modelValue === 3) return 'text-[var(--priority-high)]'
  if (props.modelValue === 2) return 'text-[var(--priority-medium)]'
  if (props.modelValue === 1) return 'text-[var(--priority-low)]'
  return 'text-[var(--text-soft)]'
})

async function openPanel(): Promise<void> {
  await show()
  await nextTick()
  panel.value?.focus()
}

function choose(value: number): void {
  emit('update:modelValue', value)
  close()
  trigger.value?.focus()
}
</script>

<template>
  <button
    ref="trigger"
    type="button"
    class="inline-flex h-7 w-auto items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--panel)] px-2.5 text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--fill)] focus:border-[var(--accent)] focus:outline-none"
    :aria-label="`优先级：${label}`"
    :aria-expanded="open"
    aria-haspopup="dialog"
    @click="toggle"
    @keydown.enter.prevent="openPanel"
    @keydown.space.prevent="openPanel"
  >
    <Flag
      :size="12"
      :stroke-width="2"
      :fill="modelValue > 0 ? 'currentColor' : 'none'"
      :class="cn('shrink-0', tone)"
      aria-hidden="true"
    />
    <span class="text-current">{{ label }}</span>
  </button>

  <Teleport to="body">
    <div
      v-if="open"
      ref="panel"
      :style="style"
      class="rounded-xl border border-[var(--border)] bg-[var(--panel-raised)] p-2 shadow-[var(--shadow-overlay)] outline-none"
      role="dialog"
      tabindex="-1"
      aria-label="选择优先级"
    >
      <PriorityPicker :model-value="modelValue" @update:model-value="choose" />
    </div>
  </Teleport>
</template>
