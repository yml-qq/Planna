<script setup lang="ts">
import { nextTick, ref, useId, watch } from 'vue'
import Button from '../../shared/components/ui/Button.vue'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ hide: []; quit: []; cancel: [] }>()

const dialog = ref<HTMLDialogElement | null>(null)
const idPrefix = `close-prompt-${useId()}`
const titleId = `${idPrefix}-title`
const messageId = `${idPrefix}-message`

watch(
  () => props.open,
  async (open) => {
    await nextTick()
    if (!dialog.value) return
    if (open && !dialog.value.open) dialog.value.showModal()
    else if (!open && dialog.value.open) dialog.value.close()
  },
  { immediate: true }
)

function onCancel(event: Event): void {
  event.preventDefault()
  emit('cancel')
}
</script>

<template>
  <dialog
    ref="dialog"
    class="m-auto w-[min(430px,calc(100vw-2rem))] rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-5 text-[var(--text)] shadow-[var(--shadow-overlay)] backdrop:bg-black/35 backdrop:backdrop-blur-[2px]"
    aria-modal="true"
    :aria-labelledby="titleId"
    :aria-describedby="messageId"
    @cancel="onCancel"
    @close="emit('cancel')"
  >
    <h2 :id="titleId" class="m-0 text-[15px] font-semibold tracking-[-0.01em]">关闭 Planna</h2>
    <p :id="messageId" class="mt-1.5 mb-5 text-[12.5px] leading-5 text-[var(--text-muted)]">
      要把 Planna 隐藏到系统托盘继续在后台运行，还是完全退出？
    </p>
    <div class="flex flex-wrap justify-end gap-2">
      <Button variant="ghost" autofocus @click="emit('cancel')">取消</Button>
      <Button variant="secondary" @click="emit('quit')">完全退出</Button>
      <Button @click="emit('hide')">隐藏到系统托盘</Button>
    </div>
  </dialog>
</template>
