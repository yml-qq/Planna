<script setup lang="ts">
import { Copy, Minus, Square, X } from '@lucide/vue'
import { onMounted, onUnmounted, ref } from 'vue'

type AppWindow = {
  minimize: () => Promise<void>
  toggleMaximize: () => Promise<void>
  close: () => Promise<void>
  isMaximized: () => Promise<boolean>
  onResized: (handler: () => void) => Promise<() => void>
}

const appWindow = ref<AppWindow | null>(null)
const maximized = ref(false)
let unlisten: (() => void) | null = null

onMounted(async () => {
  if (typeof window === 'undefined' || !('__TAURI_INTERNALS__' in window)) return
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window')
    const current = getCurrentWindow() as unknown as AppWindow
    appWindow.value = current
    maximized.value = await current.isMaximized()
    unlisten = await current.onResized(() => {
      void current.isMaximized().then((value) => {
        maximized.value = value
      }).catch(() => {
        // Window state stays as the last known value.
      })
    })
  } catch {
    appWindow.value = null
  }
})

onUnmounted(() => {
  unlisten?.()
  unlisten = null
})

function minimize(): void {
  void appWindow.value?.minimize()
}

function toggleMaximize(): void {
  void appWindow.value?.toggleMaximize()
}

function close(): void {
  void appWindow.value?.close()
}
</script>

<template>
  <div
    v-if="appWindow"
    class="flex h-full w-full items-stretch justify-end text-[var(--text-secondary)]"
    role="group"
    aria-label="窗口控制"
  >
    <button
      type="button"
      class="grid w-11 place-items-center transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)] focus-visible:bg-[var(--fill)] focus-visible:outline-none"
      aria-label="最小化"
      title="最小化"
      @click="minimize"
    >
      <Minus :size="14" aria-hidden="true" />
    </button>
    <button
      type="button"
      class="grid w-11 place-items-center transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)] focus-visible:bg-[var(--fill)] focus-visible:outline-none"
      :aria-label="maximized ? '还原' : '最大化'"
      :title="maximized ? '还原' : '最大化'"
      @click="toggleMaximize"
    >
      <Copy v-if="maximized" :size="12" aria-hidden="true" />
      <Square v-else :size="12" aria-hidden="true" />
    </button>
    <button
      type="button"
      class="grid w-11 place-items-center transition-colors hover:bg-[#c42b1c] hover:text-white focus-visible:bg-[#c42b1c] focus-visible:text-white focus-visible:outline-none"
      aria-label="关闭"
      title="关闭"
      @click="close"
    >
      <X :size="15" aria-hidden="true" />
    </button>
  </div>
</template>
