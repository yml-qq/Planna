<script setup lang="ts">
import { Flag } from '@lucide/vue'

withDefaults(
  defineProps<{
    modelValue: number
    ariaLabel?: string
  }>(),
  { ariaLabel: '优先级' }
)

const emit = defineEmits<{
  'update:modelValue': [value: number]
}>()

const options = [
  { value: 0, label: '无', title: '无优先级' },
  { value: 1, label: '低', title: '低优先级' },
  { value: 2, label: '中', title: '中优先级' },
  { value: 3, label: '高', title: '高优先级' },
  { value: 4, label: '紧急', title: '紧急优先级' }
] as const

function tone(value: number): string {
  if (value === 4) return 'text-[var(--priority-urgent)]'
  if (value === 3) return 'text-[var(--priority-high)]'
  if (value === 2) return 'text-[var(--priority-medium)]'
  if (value === 1) return 'text-[var(--priority-low)]'
  return 'text-[var(--priority-none)]'
}
</script>

<template>
  <div class="flex flex-wrap items-center gap-1" role="group" :aria-label="ariaLabel">
    <button
      v-for="option in options"
      :key="option.value"
      type="button"
      class="inline-flex h-7 items-center gap-1 rounded-md border px-1.5 text-[10.5px] font-medium transition-colors"
      :class="
        option.value === modelValue
          ? 'border-[var(--border-strong)] bg-[var(--fill)] text-[var(--text)]'
          : 'border-transparent text-[var(--text-muted)] hover:bg-[var(--fill)] hover:text-[var(--text)]'
      "
      :aria-pressed="option.value === modelValue"
      :title="option.title"
      @click="emit('update:modelValue', option.value)"
    >
      <Flag
        :size="12"
        :stroke-width="2"
        :fill="option.value > 0 ? 'currentColor' : 'none'"
        :class="tone(option.value)"
        aria-hidden="true"
      />
      <span>{{ option.label }}</span>
    </button>
  </div>
</template>
