<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import Button from '../../shared/components/ui/Button.vue'
import { cn } from '../../shared/lib/cn'

const MOODS = [
  { value: 1, emoji: '😭', label: '很糟' },
  { value: 2, emoji: '😞', label: '不好' },
  { value: 3, emoji: '😐', label: '一般' },
  { value: 4, emoji: '🙂', label: '不错' },
  { value: 5, emoji: '😍', label: '超棒' }
] as const

const props = withDefaults(
  defineProps<{
    open: boolean
    habit: { icon: string; title: string } | null
    date: string
    today: string
    initialNote?: string
    initialMood?: number | null
    busy?: boolean
  }>(),
  { initialNote: '', initialMood: null, busy: false }
)

const emit = defineEmits<{
  close: []
  confirm: [payload: { note: string; mood: number | null }]
  disable: [payload: { note: string; mood: number | null }]
}>()

const dialog = ref<HTMLDialogElement | null>(null)
const note = ref('')
const mood = ref<number | null>(null)

function payload(): { note: string; mood: number | null } {
  return { note: note.value.trim(), mood: mood.value }
}

function monthDay(date: string): string {
  const [, month, day] = date.split('-').map((part) => Number(part))
  if (!month || !day) return date
  return `${month}月${day}日`
}

watch(
  () => props.open,
  async (open) => {
    await nextTick()
    if (!dialog.value) return
    if (open) {
      note.value = props.initialNote ?? ''
      mood.value = props.initialMood ?? null
      if (!dialog.value.open) dialog.value.showModal()
    } else if (dialog.value.open) {
      dialog.value.close()
    }
  },
  { immediate: true }
)

function onCancel(event: Event): void {
  event.preventDefault()
  emit('close')
}

function submit(): void {
  if (props.busy) return
  emit('confirm', payload())
}
</script>

<template>
  <dialog
    ref="dialog"
    class="m-auto w-[min(400px,calc(100vw-2rem))] rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-0 text-[var(--text)] shadow-[var(--shadow-overlay)] backdrop:bg-black/35 backdrop:backdrop-blur-[2px]"
    aria-modal="true"
    aria-labelledby="habit-log-dialog-title"
    @cancel="onCancel"
    @close="emit('close')"
  >
    <form class="flex flex-col gap-3 p-5" @submit.prevent="submit">
      <div class="flex flex-col items-center gap-1 text-center">
        <span
          v-if="habit"
          class="grid size-11 place-items-center rounded-full bg-[linear-gradient(135deg,#fef3c7,#bbf7d0)] text-[24px] leading-none"
          aria-hidden="true"
        >
          {{ habit.icon }}
        </span>
        <h2 id="habit-log-dialog-title" class="m-0 mt-1 text-[16px] font-semibold tracking-[-0.01em]">
          {{ habit?.title ?? '打卡日志' }}
        </h2>
        <p class="m-0 text-[12px] text-[var(--text-muted)]">
          {{ monthDay(date) }}{{ date === today ? ' 今天' : '' }}
        </p>
      </div>

      <div class="flex items-center justify-center gap-2.5" role="radiogroup" aria-label="今日心情">
        <button
          v-for="entry in MOODS"
          :key="entry.value"
          type="button"
          role="radio"
          :aria-checked="mood === entry.value"
          :aria-label="entry.label"
          :title="entry.label"
          :class="
            cn(
              'grid size-9 place-items-center rounded-full text-[20px] leading-none transition-[transform,background-color,box-shadow] duration-150',
              mood === entry.value
                ? 'scale-110 bg-[var(--accent-soft)] shadow-[0_0_0_2px_var(--accent)]'
                : 'bg-[var(--fill)] grayscale-[35%] hover:scale-105 hover:grayscale-0'
            )
          "
          @click="mood = mood === entry.value ? null : entry.value"
        >
          <span aria-hidden="true">{{ entry.emoji }}</span>
        </button>
      </div>

      <label class="sr-only" for="habit-log-note">打卡心得</label>
      <textarea
        id="habit-log-note"
        v-model="note"
        rows="4"
        maxlength="2000"
        placeholder="目标达成！记录一下心得吧"
        class="w-full resize-none rounded-xl border border-[var(--border-strong)] bg-[var(--panel)] px-3 py-2.5 text-[13px] leading-5 text-[var(--text)] transition-[border-color,box-shadow] placeholder:text-[var(--text-muted)] hover:border-[var(--accent)] focus:border-[var(--accent)] focus:shadow-[0_0_0_3px_var(--accent-soft)] focus:outline-none"
      />

      <div class="mt-1 flex items-center justify-between gap-2">
        <button
          type="button"
          class="rounded-md px-1 py-1 text-[12.5px] font-medium text-[var(--accent)] transition-colors hover:text-[var(--accent-hover)] disabled:opacity-50"
          :disabled="busy"
          @click="emit('disable', payload())"
        >
          不再显示
        </button>
        <div class="flex items-center gap-2">
          <Button type="submit" class="h-8 w-[72px] px-0 text-[12.5px]" :disabled="busy">
            确定
          </Button>
          <Button
            variant="secondary"
            class="h-8 w-[72px] px-0 text-[12.5px]"
            :disabled="busy"
            @click="emit('close')"
          >
            取消
          </Button>
        </div>
      </div>
    </form>
  </dialog>
</template>