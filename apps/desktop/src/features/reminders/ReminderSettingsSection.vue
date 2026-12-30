<script setup lang="ts">
import { Clock } from '@lucide/vue'
import { computed, onMounted, ref, watch } from 'vue'
import Button from '../../shared/components/ui/Button.vue'
import Input from '../../shared/components/ui/Input.vue'
import { useReminderStore } from './reminderStore'
import { normalizeReminderSettings, type ReminderSettings } from './types'

const reminders = useReminderStore()
const quietStart = ref('22:00')
const quietEnd = ref('07:00')
const feedback = ref<string | null>(null)

const permissionText = computed(() => {
  if (reminders.permission === 'granted') return '系统通知已授权，窗口最小化时会发送系统通知。'
  if (reminders.permission === 'denied') return '系统通知未授权，提醒会以应用内弹窗展示。'
  return '尚未确认系统通知权限，首次启用提醒时会请求授权。'
})

watch(
  () => [reminders.settings.quietHours.start, reminders.settings.quietHours.end] as const,
  ([start, end]) => {
    quietStart.value = start
    quietEnd.value = end
  },
  { immediate: true }
)

function isValidTime(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
}

function nextSettings(patch: {
  systemNotifications?: boolean
  soundEnabled?: boolean
  quietHours?: Partial<ReminderSettings['quietHours']>
}): ReminderSettings {
  return normalizeReminderSettings({
    ...reminders.settings,
    ...patch,
    quietHours: { ...reminders.settings.quietHours, ...(patch.quietHours ?? {}) }
  })
}

async function toggleSystemNotifications(): Promise<void> {
  feedback.value = null
  const ok = await reminders.updateSettings(
    nextSettings({ systemNotifications: !reminders.settings.systemNotifications })
  )
  if (!ok) feedback.value = '提醒设置保存失败，请重试。'
}

async function toggleSound(): Promise<void> {
  feedback.value = null
  const ok = await reminders.updateSettings(
    nextSettings({ soundEnabled: !reminders.settings.soundEnabled })
  )
  if (!ok) feedback.value = '提醒设置保存失败，请重试。'
}

async function toggleQuietHours(): Promise<void> {
  feedback.value = null
  const enabled = !reminders.settings.quietHours.enabled
  const start = isValidTime(quietStart.value) ? quietStart.value : reminders.settings.quietHours.start
  const end = isValidTime(quietEnd.value) ? quietEnd.value : reminders.settings.quietHours.end
  const ok = await reminders.updateSettings(
    nextSettings({ quietHours: { enabled, start, end } })
  )
  if (!ok) feedback.value = '提醒设置保存失败，请重试。'
}

async function saveQuietHours(): Promise<void> {
  feedback.value = null
  if (!isValidTime(quietStart.value) || !isValidTime(quietEnd.value)) {
    feedback.value = '免打扰时间格式应为 HH:MM。'
    return
  }
  const ok = await reminders.updateSettings(
    nextSettings({
      quietHours: {
        enabled: reminders.settings.quietHours.enabled,
        start: quietStart.value,
        end: quietEnd.value
      }
    })
  )
  if (!ok) feedback.value = '提醒设置保存失败，请重试。'
}

async function requestPermission(): Promise<void> {
  feedback.value = null
  await reminders.requestPermission()
}

async function sendTest(): Promise<void> {
  feedback.value = null
  await reminders.test()
  if (reminders.error === 'REMINDER_TEST_FAILED') feedback.value = '测试提醒发送失败。'
}

onMounted(() => {
  void reminders.init()
})
</script>

<template>
  <div class="mt-3 rounded-xl border border-[var(--border)] bg-[var(--panel-raised)] p-4">
    <div class="flex items-start gap-3">
      <span
        class="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]"
        aria-hidden="true"
      >
        <Clock :size="16" />
      </span>
      <div class="min-w-0">
        <p class="m-0 text-[13px] font-medium">提醒</p>
        <p class="mt-0.5 mb-0 text-[11px] leading-5 text-[var(--text-muted)]">
          任务、子任务和习惯由桌面端本地调度。应用关闭后不会提醒，下次启动会补发 24 小时内错过的提醒。
        </p>
      </div>
    </div>

    <div class="mt-4 flex items-center justify-between gap-4 border-t border-[var(--border)] pt-3.5">
      <div class="min-w-0">
        <p class="m-0 text-[12.5px] font-medium">系统通知</p>
        <p class="mt-0.5 mb-0 text-[11px] leading-5 text-[var(--text-muted)]">
          {{ permissionText }}
        </p>
      </div>
      <button
        type="button"
        role="switch"
        :aria-checked="reminders.settings.systemNotifications"
        aria-label="系统通知"
        :disabled="reminders.saving"
        :class="[
          'relative h-5 w-9 shrink-0 rounded-full border transition-colors duration-150 disabled:opacity-50',
          reminders.settings.systemNotifications
            ? 'border-transparent bg-[var(--accent)]'
            : 'border-[var(--border)] bg-[var(--fill-strong)]'
        ].join(' ')"
        @click="toggleSystemNotifications"
      >
        <span
          :class="[
            'absolute top-0.5 left-0.5 size-[14px] rounded-full border border-[var(--border)] bg-[var(--panel)] shadow-[var(--shadow-xs)] transition-transform duration-150',
            reminders.settings.systemNotifications ? 'translate-x-4' : ''
          ].join(' ')"
          aria-hidden="true"
        />
      </button>
    </div>

    <div class="mt-3 flex items-center justify-between gap-4 border-t border-[var(--border)] pt-3.5">
      <div class="min-w-0">
        <p class="m-0 text-[12.5px] font-medium">提醒声音</p>
        <p class="mt-0.5 mb-0 text-[11px] leading-5 text-[var(--text-muted)]">
          提醒触发时播放提示音；关闭后只保留系统通知和应用内弹窗。
        </p>
      </div>
      <button
        type="button"
        role="switch"
        :aria-checked="reminders.settings.soundEnabled"
        aria-label="提醒声音"
        :disabled="reminders.saving"
        :class="[
          'relative h-5 w-9 shrink-0 rounded-full border transition-colors duration-150 disabled:opacity-50',
          reminders.settings.soundEnabled
            ? 'border-transparent bg-[var(--accent)]'
            : 'border-[var(--border)] bg-[var(--fill-strong)]'
        ].join(' ')"
        @click="toggleSound"
      >
        <span
          :class="[
            'absolute top-0.5 left-0.5 size-[14px] rounded-full border border-[var(--border)] bg-[var(--panel)] shadow-[var(--shadow-xs)] transition-transform duration-150',
            reminders.settings.soundEnabled ? 'translate-x-4' : ''
          ].join(' ')"
          aria-hidden="true"
        />
      </button>
    </div>

    <div class="mt-3 border-t border-[var(--border)] pt-3.5">
      <div class="flex items-center justify-between gap-4">
        <div class="min-w-0">
          <p class="m-0 text-[12.5px] font-medium">免打扰时间</p>
          <p class="mt-0.5 mb-0 text-[11px] leading-5 text-[var(--text-muted)]">
            命中时延迟到免打扰结束后提醒，不修改任务或习惯原始时间。
          </p>
        </div>
        <button
          type="button"
          role="switch"
          :aria-checked="reminders.settings.quietHours.enabled"
          aria-label="免打扰时间"
          :disabled="reminders.saving"
          :class="[
            'relative h-5 w-9 shrink-0 rounded-full border transition-colors duration-150 disabled:opacity-50',
            reminders.settings.quietHours.enabled
              ? 'border-transparent bg-[var(--accent)]'
              : 'border-[var(--border)] bg-[var(--fill-strong)]'
          ].join(' ')"
          @click="toggleQuietHours"
        >
          <span
            :class="[
              'absolute top-0.5 left-0.5 size-[14px] rounded-full border border-[var(--border)] bg-[var(--panel)] shadow-[var(--shadow-xs)] transition-transform duration-150',
              reminders.settings.quietHours.enabled ? 'translate-x-4' : ''
            ].join(' ')"
            aria-hidden="true"
          />
        </button>
      </div>
      <div
        v-if="reminders.settings.quietHours.enabled"
        class="mt-3 flex flex-wrap items-center gap-2"
      >
        <Input
          v-model="quietStart"
          type="time"
          class="h-8 w-[104px]"
          aria-label="免打扰开始时间"
          :disabled="reminders.saving"
          @change="saveQuietHours"
        />
        <span class="text-[12px] text-[var(--text-muted)]">至</span>
        <Input
          v-model="quietEnd"
          type="time"
          class="h-8 w-[104px]"
          aria-label="免打扰结束时间"
          :disabled="reminders.saving"
          @change="saveQuietHours"
        />
      </div>
    </div>

    <div class="mt-3 flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-3.5">
      <Button variant="secondary" size="sm" :disabled="reminders.saving" @click="sendTest">
        <Clock :size="13" aria-hidden="true" />发送测试提醒
      </Button>
      <Button
        v-if="reminders.permission !== 'granted'"
        variant="ghost"
        size="sm"
        @click="requestPermission"
      >
        请求通知权限
      </Button>
      <p
        v-if="feedback"
        class="m-0 w-full rounded-lg bg-[var(--danger-soft)] px-2.5 py-1.5 text-[11.5px] leading-4 text-[var(--danger)]"
        role="alert"
      >
        {{ feedback }}
      </p>
    </div>
  </div>
</template>
