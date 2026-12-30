<script setup lang="ts">
import { Check, Clock, X } from '@lucide/vue'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useShellStore } from '../../app/shell-store'
import { useWorkspaceStore } from '../../app/workspace'
import { dateInTimeZone, isLogDone } from '../../habits'
import Button from '../../shared/components/ui/Button.vue'
import { useReminderStore } from './reminderStore'
import type { ReminderEvent } from './types'

const router = useRouter()
const shell = useShellStore()
const workspace = useWorkspaceStore()
const reminders = useReminderStore()
const busy = ref(false)
const feedback = ref<string | null>(null)

const current = computed(() => reminders.current)
const isTest = computed(() => current.value?.deliveryKey.startsWith('test:') ?? false)
const presets = computed(() => {
  const values = reminders.settings.snoozePresets ?? []
  return values.length > 0 ? values : [10, 30, 60]
})
const remainingCount = computed(() => Math.max(0, reminders.queue.length - 1))
const timeLabel = computed(() => {
  const value = current.value?.firedAt ?? current.value?.scheduledFor
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  }).format(date)
})

function formatMinutes(minutes: number): string {
  return minutes >= 60 && minutes % 60 === 0 ? `${minutes / 60} 小时` : `${minutes} 分钟`
}

async function openReminder(event: ReminderEvent): Promise<void> {
  if (event.deliveryKey.startsWith('test:')) return
  await reminders.dismiss(event.deliveryKey)
  if (event.entityType === 'habit') {
    await router.push('/habits')
    return
  }
  await router.push('/tasks')
  shell.selectTask(event.entityType === 'step' ? (event.parentId ?? event.entityId) : event.entityId)
}

async function completeReminder(event: ReminderEvent): Promise<void> {
  if (busy.value) return
  if (event.deliveryKey.startsWith('test:')) {
    await reminders.dismiss(event.deliveryKey)
    return
  }
  busy.value = true
  feedback.value = null
  try {
    if (event.entityType === 'task') {
      const task = workspace.taskItems.find((entry) => entry.id === event.entityId)
      if (!task || task.status === 'done' || task.status === 'archived') {
        await reminders.dismiss(event.deliveryKey)
        return
      }
      if (await workspace.setTaskStatus(task, 'done')) {
        await reminders.dismiss(event.deliveryKey)
      } else {
        feedback.value = '任务没有完成成功，请重试。'
      }
      return
    }
    if (event.entityType === 'step') {
      const parentId = event.parentId
      if (!parentId) {
        await reminders.dismiss(event.deliveryKey)
        return
      }
      await workspace.loadSteps(parentId)
      const step = workspace.steps.find((entry) => entry.id === event.entityId)
      if (!step) {
        feedback.value = '没有找到对应子任务，可能已被删除。'
        return
      }
      if (step.isDone) {
        await reminders.dismiss(event.deliveryKey)
        return
      }
      if (await workspace.toggleStep(step)) {
        await reminders.dismiss(event.deliveryKey)
      } else {
        feedback.value = '子任务没有完成成功，请重试。'
      }
      return
    }
    const habit = workspace.habitItems.find((entry) => entry.id === event.entityId)
    if (!habit) {
      await reminders.dismiss(event.deliveryKey)
      return
    }
    const day = dateInTimeZone(habit.timeZone, new Date())
    const log = (workspace.habitLogs[habit.id] ?? []).find((entry) => entry.logDate === day)
    if (isLogDone(habit, log)) {
      await reminders.dismiss(event.deliveryKey)
      return
    }
    const result = await workspace.completeHabitToday(habit.id)
    if (result?.completed) {
      await reminders.dismiss(event.deliveryKey)
    } else {
      feedback.value = '习惯没有打卡成功，请重试。'
    }
  } finally {
    busy.value = false
  }
}

async function snoozeReminder(event: ReminderEvent, minutes: number): Promise<void> {
  if (busy.value || event.deliveryKey.startsWith('test:')) return
  busy.value = true
  feedback.value = null
  try {
    const ok = await reminders.snooze(event.deliveryKey, minutes)
    if (!ok) feedback.value = '稍后提醒设置失败，请重试。'
  } finally {
    busy.value = false
  }
}

function closeReminder(event: ReminderEvent): void {
  void reminders.dismiss(event.deliveryKey)
}

onMounted(() => {
  void reminders.init()
})

onUnmounted(() => {
  reminders.dispose()
})
</script>

<template>
  <Teleport to="body">
    <div
      v-if="current"
      class="fixed right-4 bottom-4 z-[80] w-[min(360px,calc(100vw-2rem))]"
      role="alertdialog"
      aria-live="assertive"
      aria-label="提醒"
    >
      <div
        class="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--panel-raised)] text-[var(--text)] shadow-[var(--shadow-overlay)]"
      >
        <div class="flex items-start gap-3 p-3.5">
          <span
            class="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]"
            aria-hidden="true"
          >
            <Clock :size="16" />
          </span>
          <div class="min-w-0 flex-1">
            <div class="flex items-start justify-between gap-2">
              <p class="m-0 text-[13px] leading-5 font-semibold">{{ current.title }}</p>
              <button
                type="button"
                class="-mr-1 grid size-6 shrink-0 place-items-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
                aria-label="关闭提醒"
                @click="closeReminder(current)"
              >
                <X :size="14" aria-hidden="true" />
              </button>
            </div>
            <p class="mt-0.5 mb-0 text-[12.5px] leading-5 break-words text-[var(--text-secondary)]">
              {{ current.body }}
            </p>
            <p class="mt-1.5 mb-0 text-[11px] leading-4 text-[var(--text-muted)]">
              {{ timeLabel }}
              <template v-if="remainingCount > 0"> · 还有 {{ remainingCount }} 条提醒</template>
            </p>
          </div>
        </div>

        <p
          v-if="feedback"
          class="mx-3.5 mt-0 mb-3 rounded-lg bg-[var(--danger-soft)] px-2.5 py-1.5 text-[11.5px] leading-4 text-[var(--danger)]"
          role="alert"
        >
          {{ feedback }}
        </p>

        <div
          v-if="isTest"
          class="flex justify-end border-t border-[var(--border)] px-3.5 py-2.5"
        >
          <Button size="sm" @click="closeReminder(current)">知道了</Button>
        </div>
        <div v-else class="flex flex-col gap-2 border-t border-[var(--border)] p-2.5">
          <div class="flex justify-end gap-2">
            <Button
              variant="secondary"
              size="sm"
              :disabled="busy"
              @click="openReminder(current)"
            >
              打开
            </Button>
            <Button size="sm" :disabled="busy" @click="completeReminder(current)">
              <Check :size="13" aria-hidden="true" />完成
            </Button>
          </div>
          <div class="flex items-center gap-1.5 border-t border-[var(--border)] pt-2">
            <span class="shrink-0 text-[11px] text-[var(--text-muted)]">稍后提醒</span>
            <div class="ml-auto flex items-center gap-1.5">
              <button
                v-for="minutes in presets"
                :key="minutes"
                type="button"
                class="rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 py-1 text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)] disabled:opacity-50"
                :disabled="busy"
                @click="snoozeReminder(current, minutes)"
              >
                {{ formatMinutes(minutes) }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>
