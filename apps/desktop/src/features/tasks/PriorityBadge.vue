<script setup lang="ts">
import { Flag } from '@lucide/vue'
import { computed } from 'vue'

const props = defineProps<{
  priority: number
}>()

const label = computed(() => {
  if (props.priority === 4) return '紧急'
  if (props.priority === 3) return '高'
  if (props.priority === 2) return '中'
  if (props.priority === 1) return '低'
  return ''
})

const tone = computed(() => {
  if (props.priority === 4) return 'text-[var(--priority-urgent)]'
  if (props.priority === 3) return 'text-[var(--priority-high)]'
  if (props.priority === 2) return 'text-[var(--priority-medium)]'
  if (props.priority === 1) return 'text-[var(--priority-low)]'
  return 'text-[var(--priority-none)]'
})

const title = computed(() =>
  props.priority === 0 ? '未设置优先级' : `优先级：${label.value}`
)
</script>

<template>
  <span
    v-if="priority > 0"
    class="inline-flex shrink-0 items-center"
    role="img"
    :title="title"
    :aria-label="title"
  >
    <Flag
      :size="13"
      :stroke-width="2"
      :fill="priority > 0 ? 'currentColor' : 'none'"
      :class="tone"
      aria-hidden="true"
    />
  </span>
</template>
