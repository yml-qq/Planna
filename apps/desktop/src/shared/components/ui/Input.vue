<script setup lang="ts">
import { ref } from 'vue'
import { cn } from '../../lib/cn'

defineOptions({ inheritAttrs: false })

const input = ref<HTMLInputElement | null>(null)

function focus(): void {
  input.value?.focus()
}

defineExpose({ focus })

withDefaults(
  defineProps<{
    modelValue?: string | number | null
    type?: string
  }>(),
  {
    modelValue: '',
    type: 'text'
  }
)

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()
</script>

<template>
  <input
    ref="input"
    v-bind="$attrs"
    :type="type"
    :value="modelValue ?? ''"
    :class="
      cn(
        'h-[var(--row)] w-full min-w-0 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 text-[length:var(--font-ui)] text-[var(--text)] shadow-[var(--shadow-xs)] transition-[border-color,box-shadow] placeholder:text-[var(--text-muted)] hover:border-[var(--border-strong)] focus:border-[var(--accent)] focus:shadow-[0_0_0_3px_var(--accent-soft)] focus:outline-none focus-visible:outline-none',
        $attrs.class as string | undefined
      )
    "
    @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)"
  />
</template>