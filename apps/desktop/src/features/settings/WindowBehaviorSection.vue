<script setup lang="ts">
import { Power } from '@lucide/vue'
import { onMounted, ref } from 'vue'
import {
  createWindowBehaviorBridge,
  defaultWindowSettings,
  type CloseBehavior,
  type WindowSettings
} from './window-behavior'

const bridge = createWindowBehaviorBridge()
const settings = ref<WindowSettings>(defaultWindowSettings())
const loading = ref(true)
const saving = ref(false)
const feedback = ref<string | null>(null)

const closeOptions: Array<{
  value: CloseBehavior
  label: string
  hint: string
}> = [
  {
    value: 'tray',
    label: '隐藏到系统托盘（推荐）',
    hint: 'Planna 继续在后台运行，提醒仍会触发；点击托盘图标可重新打开窗口。'
  },
  {
    value: 'quit',
    label: '完全退出 Planna',
    hint: '立即结束程序，后台提醒也会停止。'
  },
  {
    value: 'ask',
    label: '每次询问',
    hint: '每次关闭时选择隐藏到系统托盘或完全退出。'
  }
]

async function load(): Promise<void> {
  loading.value = true
  try {
    settings.value = await bridge.get()
  } catch {
    feedback.value = '窗口设置加载失败，请重试。'
  } finally {
    loading.value = false
  }
}

async function apply(next: WindowSettings): Promise<void> {
  if (saving.value) return
  const previous = settings.value
  settings.value = next
  saving.value = true
  feedback.value = null
  try {
    settings.value = await bridge.update(next)
  } catch {
    settings.value = previous
    feedback.value = '设置保存失败，请重试。'
  } finally {
    saving.value = false
  }
}

function setCloseBehavior(value: CloseBehavior): void {
  if (saving.value || settings.value.closeBehavior === value) return
  void apply({ ...settings.value, closeBehavior: value })
}

function toggleAutoStart(): void {
  if (saving.value) return
  void apply({ ...settings.value, autoStart: !settings.value.autoStart })
}

function toggleAutoStartHidden(): void {
  if (saving.value) return
  void apply({ ...settings.value, autoStartHidden: !settings.value.autoStartHidden })
}

onMounted(() => {
  void load()
})
</script>

<template>
  <div class="mt-3 rounded-xl border border-[var(--border)] bg-[var(--panel-raised)] p-4">
    <div class="flex items-start gap-3">
      <span
        class="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]"
        aria-hidden="true"
      >
        <Power :size="16" />
      </span>
      <div class="min-w-0">
        <p class="m-0 text-[13px] font-medium">窗口与启动</p>
        <p class="mt-0.5 mb-0 text-[11px] leading-5 text-[var(--text-muted)]">
          控制关闭窗口后的行为和登录系统时的启动方式。设置只影响这台电脑。
        </p>
      </div>
    </div>

    <div class="mt-4 border-t border-[var(--border)] pt-3.5">
      <p class="m-0 text-[12.5px] font-medium">关闭主窗口时</p>
      <p class="mt-0.5 mb-0 text-[11px] leading-5 text-[var(--text-muted)]">
        点击窗口右上角关闭或按 Alt+F4 时执行。
      </p>
      <div class="mt-2.5 grid gap-2" role="radiogroup" aria-label="关闭主窗口时">
        <button
          v-for="option in closeOptions"
          :key="option.value"
          type="button"
          :disabled="loading || saving"
          :class="[
            'flex items-start gap-2.5 rounded-lg border p-2.5 text-left transition-colors duration-150 disabled:opacity-50',
            settings.closeBehavior === option.value
              ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
              : 'border-[var(--border)] bg-[var(--panel)] hover:bg-[var(--fill)]'
          ].join(' ')"
          role="radio"
          :aria-checked="settings.closeBehavior === option.value"
          @click="setCloseBehavior(option.value)"
        >
          <span
            :class="[
              'mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border',
              settings.closeBehavior === option.value
                ? 'border-[var(--accent)]'
                : 'border-[var(--border-strong)]'
            ].join(' ')"
            aria-hidden="true"
          >
            <span
              v-if="settings.closeBehavior === option.value"
              class="size-2 rounded-full bg-[var(--accent)]"
            />
          </span>
          <span class="min-w-0">
            <span class="block text-[12px] font-medium text-[var(--text)]">
              {{ option.label }}
            </span>
            <span class="mt-0.5 block text-[11px] leading-4 text-[var(--text-muted)]">
              {{ option.hint }}
            </span>
          </span>
        </button>
      </div>
    </div>

    <div class="mt-3.5 border-t border-[var(--border)] pt-3.5">
      <div class="flex items-center justify-between gap-4">
        <div class="min-w-0">
          <p class="m-0 text-[12.5px] font-medium">开机自启动</p>
          <p class="mt-0.5 mb-0 text-[11px] leading-5 text-[var(--text-muted)]">
            登录系统后自动启动 Planna。
          </p>
        </div>
        <button
          type="button"
          role="switch"
          :aria-checked="settings.autoStart"
          aria-label="开机自启动"
          :disabled="loading || saving"
          :class="[
            'relative h-5 w-9 shrink-0 rounded-full border transition-colors duration-150 disabled:opacity-50',
            settings.autoStart
              ? 'border-transparent bg-[var(--accent)]'
              : 'border-[var(--border)] bg-[var(--fill-strong)]'
          ].join(' ')"
          @click="toggleAutoStart"
        >
          <span
            :class="[
              'absolute top-0.5 left-0.5 size-[14px] rounded-full border border-[var(--border)] bg-[var(--panel)] shadow-[var(--shadow-xs)] transition-transform duration-150',
              settings.autoStart ? 'translate-x-4' : ''
            ].join(' ')"
            aria-hidden="true"
          />
        </button>
      </div>

      <div
        v-if="settings.autoStart"
        class="mt-3 flex items-center justify-between gap-4 rounded-lg border border-[var(--border)] bg-[var(--panel)] p-3"
      >
        <div class="min-w-0">
          <p class="m-0 text-[12px] font-medium">开机自启动时不打开主窗口</p>
          <p class="mt-0.5 mb-0 text-[11px] leading-5 text-[var(--text-muted)]">
            启动后只在系统托盘运行，不弹出主窗口；需要时从托盘打开。
          </p>
        </div>
        <button
          type="button"
          role="switch"
          :aria-checked="settings.autoStartHidden"
          aria-label="开机自启动时不打开主窗口"
          :disabled="loading || saving"
          :class="[
            'relative h-5 w-9 shrink-0 rounded-full border transition-colors duration-150 disabled:opacity-50',
            settings.autoStartHidden
              ? 'border-transparent bg-[var(--accent)]'
              : 'border-[var(--border)] bg-[var(--fill-strong)]'
          ].join(' ')"
          @click="toggleAutoStartHidden"
        >
          <span
            :class="[
              'absolute top-0.5 left-0.5 size-[14px] rounded-full border border-[var(--border)] bg-[var(--panel)] shadow-[var(--shadow-xs)] transition-transform duration-150',
              settings.autoStartHidden ? 'translate-x-4' : ''
            ].join(' ')"
            aria-hidden="true"
          />
        </button>
      </div>

      <p
        v-if="feedback"
        class="mt-3 mb-0 rounded-lg bg-[var(--danger-soft)] px-2.5 py-1.5 text-[11.5px] leading-4 text-[var(--danger)]"
        role="alert"
      >
        {{ feedback }}
      </p>
    </div>
  </div>
</template>
