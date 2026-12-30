<script setup lang="ts">
import { ChevronDown } from '@lucide/vue'
import { computed, useAttrs } from 'vue'
import { cn } from '../../lib/cn'

defineOptions({ inheritAttrs: false })

const props = withDefaults(
  defineProps<{
    modelValue?: string | number
  }>(),
  { modelValue: '' }
)

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const attrs = useAttrs()
const wrapperClass = computed(() => attrs.class)
const selectAttrs = computed(() => {
  const { class: _class, ...rest } = attrs
  return rest
})
</script>

<template>
  <div :class="cn('relative min-w-0', wrapperClass as string | undefined)">
    <select
      v-bind="selectAttrs"
      class="h-[var(--row)] w-full appearance-none rounded-lg border border-[var(--border)] bg-[var(--panel)] pr-8 pl-2.5 text-[length:var(--font-ui)] text-[var(--text)] shadow-[var(--shadow-xs)] transition-[border-color,box-shadow] hover:border-[var(--border-strong)] focus:border-[var(--accent)] focus:shadow-[0_0_0_3px_var(--accent-soft)] focus:outline-none focus-visible:outline-none"
      :value="props.modelValue"
      @change="emit('update:modelValue', ($event.target as HTMLSelectElement).value)"
    >
      <slot />
    </select>
    <ChevronDown
      class="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-[var(--text-soft)]"
      :size="14"
      aria-hidden="true"
    />
  </div>
</template>