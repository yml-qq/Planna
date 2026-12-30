<script setup lang="ts">
import { nextTick, ref, useId, watch } from 'vue'
import Button from './ui/Button.vue'

const props = defineProps<{
  open: boolean
  title: string
  message: string
  confirmLabel?: string
}>()

const emit = defineEmits<{ confirm: []; cancel: [] }>()
const dialog = ref<HTMLDialogElement | null>(null)
const idPrefix = `confirm-${useId()}`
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
    class="m-auto w-[min(400px,calc(100vw-2rem))] rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-5 text-[var(--text)] shadow-[var(--shadow-overlay)] backdrop:bg-black/35 backdrop:backdrop-blur-[2px]"
    aria-modal="true"
    :aria-labelledby="titleId"
    :aria-describedby="messageId"
    @cancel="onCancel"
    @close="emit('cancel')"
  >
    <h2 :id="titleId" class="m-0 text-[15px] font-semibold tracking-[-0.01em]">{{ title }}</h2>
    <p :id="messageId" class="mt-1.5 mb-5 text-[12.5px] leading-5 text-[var(--text-muted)]">
      {{ message }}
    </p>
    <div class="flex justify-end gap-2">
      <Button variant="ghost" autofocus @click="emit('cancel')">取消</Button>
      <Button @click="emit('confirm')">{{ confirmLabel ?? '确认' }}</Button>
    </div>
  </dialog>
</template>