<script setup lang="ts">
import { Check, CircleDashed } from '@lucide/vue'
import type { Task } from '../../api'

defineProps<{
  task: Task
}>()

const emit = defineEmits<{
  toggle: []
}>()
</script>

<template>
  <button
    type="button"
    class="grid size-6 shrink-0 place-items-center rounded-full transition-colors hover:bg-[var(--fill)]"
    :aria-label="task.status === 'done' ? '标记为未完成' : '标记为已完成'"
    :aria-pressed="task.status === 'done'"
    :title="task.status === 'done' ? '标记为未完成' : '标记为已完成'"
    @click.stop="emit('toggle')"
  >
    <span
      v-if="task.status === 'done'"
      class="grid size-[18px] place-items-center rounded-full bg-[var(--success)] text-white"
    >
      <Check :size="11" :stroke-width="3" aria-hidden="true" />
    </span>
    <CircleDashed v-else :size="18" class="text-[var(--text-muted)]" aria-hidden="true" />
  </button>
</template>
