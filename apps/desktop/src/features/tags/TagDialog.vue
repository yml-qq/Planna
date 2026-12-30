<script setup lang="ts">
import { X } from '@lucide/vue'
import { computed, nextTick, ref, watch } from 'vue'
import Button from '../../shared/components/ui/Button.vue'
import Input from '../../shared/components/ui/Input.vue'

const props = withDefaults(
  defineProps<{
    open: boolean
    busy?: boolean
    error?: string | null
  }>(),
  { busy: false, error: null }
)

const emit = defineEmits<{
  close: []
  save: [input: { name: string; description: string; color: string }]
}>()

const dialog = ref<HTMLDialogElement | null>(null)
const nameInput = ref<{ focus: () => void } | null>(null)
const name = ref('')
const description = ref('')
const color = ref('#D63B3F')
const themeColor = ref('#D63B3F')
const COLORS = ['#3B82F6', '#8B5CF6', '#10B981', '#F59E0B', '#EC4899', '#EF4444', '#9CA3AF']

const swatches = computed(() => {
  const values = [themeColor.value, ...COLORS]
  if (color.value && !values.includes(color.value)) values.unshift(color.value)
  return [...new Set(values)]
})
const validColor = computed(() => /^#[0-9a-fA-F]{6}$/.test(color.value))
const canSubmit = computed(() =>
  name.value.trim().length > 0 && name.value.trim().length <= 60 && validColor.value && !props.busy
)
const errorText = computed(() => {
  switch (props.error) {
    case 'INVALID_TAG_NAME':
      return '标签名称需要 1 到 60 个字。'
    case 'INVALID_TAG_DESCRIPTION':
      return '标签描述最多 2000 个字。'
    case 'INVALID_TAG_COLOR':
      return '颜色值需要是 #RRGGBB。'
    case 'TAG_NAME_CONFLICT':
      return '已经有同名标签。'
    case 'INVALID_TAG':
      return '请检查标签名称、描述和颜色。'
    case 'TAG_SAVE_FAILED':
      return '标签没有保存成功，请再试一次。'
    default:
      return ''
  }
})

function resolveThemeColor(): string {
  if (typeof document === 'undefined') return '#D63B3F'
  const value = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()
  return /^#[0-9a-fA-F]{6}$/.test(value) ? value : '#D63B3F'
}

function submit(): void {
  if (!canSubmit.value) return
  emit('save', {
    name: name.value.trim(),
    description: description.value.trim(),
    color: color.value.toUpperCase()
  })
}

function onCancel(event: Event): void {
  event.preventDefault()
  emit('close')
}

watch(
  () => props.open,
  async (open) => {
    await nextTick()
    if (!dialog.value) return
    if (open) {
      themeColor.value = resolveThemeColor()
      name.value = ''
      description.value = ''
      color.value = themeColor.value
      if (!dialog.value.open) dialog.value.showModal()
      await nextTick()
      nameInput.value?.focus()
    } else if (dialog.value.open) {
      dialog.value.close()
    }
  }
)
</script>

<template>
  <dialog
    ref="dialog"
    class="m-auto w-[min(480px,calc(100vw-2rem))] rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-0 text-[var(--text)] shadow-[var(--shadow-overlay)] backdrop:bg-black/35 backdrop:backdrop-blur-[2px]"
    aria-modal="true"
    aria-labelledby="tag-dialog-title"
    @cancel="onCancel"
    @close="emit('close')"
  >
    <form class="grid gap-4 p-5" @submit.prevent="submit">
      <div class="flex items-start justify-between gap-3">
        <div>
          <h2 id="tag-dialog-title" class="m-0 text-[15px] font-semibold tracking-[-0.01em]">
            新建标签
          </h2>
          <p class="mt-1 mb-0 text-[12px] leading-5 text-[var(--text-muted)]">
            用名称、描述和颜色区分任务标签。
          </p>
        </div>
        <button
          type="button"
          class="grid size-7 shrink-0 place-items-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
          aria-label="关闭"
          @click="emit('close')"
        >
          <X :size="16" aria-hidden="true" />
        </button>
      </div>

      <label class="grid gap-1.5">
        <span class="text-[11px] font-medium text-[var(--text-muted)]">名称</span>
        <Input
          ref="nameInput"
          v-model="name"
          type="text"
          maxlength="60"
          placeholder="例如：沟通、配合、开发、线下"
          autocomplete="off"
        />
      </label>

      <label class="grid gap-1.5">
        <span class="text-[11px] font-medium text-[var(--text-muted)]">描述</span>
        <textarea
          v-model="description"
          class="min-h-[70px] w-full resize-y rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 py-2 text-[length:var(--font-ui)] leading-5 text-[var(--text)] shadow-[var(--shadow-xs)] transition-[border-color,box-shadow] placeholder:text-[var(--text-muted)] hover:border-[var(--border-strong)] focus:border-[var(--accent)] focus:shadow-[0_0_0_3px_var(--accent-soft)] focus:outline-none"
          maxlength="2000"
          placeholder="这个标签用于什么？可选"
        />
      </label>

      <div class="grid gap-2">
        <span class="text-[11px] font-medium text-[var(--text-muted)]">颜色</span>
        <div class="flex flex-wrap items-center gap-2">
          <button
            v-for="swatch in swatches"
            :key="swatch"
            type="button"
            class="size-7 rounded-full border-2 border-transparent transition-transform hover:scale-105"
            :class="color.toLowerCase() === swatch.toLowerCase() && 'ring-2 ring-[var(--text)] ring-offset-2 ring-offset-[var(--panel)]'"
            :style="{ backgroundColor: swatch }"
            :aria-label="swatch === themeColor ? '主题色' : `颜色 ${swatch}`"
            :aria-pressed="color.toLowerCase() === swatch.toLowerCase()"
            @click="color = swatch"
          />
        </div>
        <div class="mt-1 flex items-center gap-2">
          <input
            type="color"
            class="size-8 cursor-pointer rounded-md border border-[var(--border)] bg-transparent p-0.5"
            :value="validColor ? color : themeColor"
            aria-label="自定义标签颜色"
            @input="color = ($event.target as HTMLInputElement).value.toUpperCase()"
          />
          <Input
            v-model="color"
            class="h-8 w-28 font-mono text-[12px] uppercase"
            type="text"
            maxlength="7"
            aria-label="标签颜色值"
          />
          <span v-if="!validColor" class="text-[10.5px] text-[var(--danger)]">
            需要 #RRGGBB
          </span>
        </div>
      </div>

      <p
        v-if="errorText"
        class="m-0 rounded-lg border border-[color-mix(in_srgb,var(--danger)_25%,transparent)] bg-[var(--danger-soft)] px-3 py-2 text-[11px] text-[var(--danger)]"
        role="alert"
      >
        {{ errorText }}
      </p>

      <div class="flex justify-end gap-2">
        <Button variant="secondary" type="button" @click="emit('close')">取消</Button>
        <Button type="submit" :disabled="!canSubmit">{{ busy ? '保存中…' : '创建标签' }}</Button>
      </div>
    </form>
  </dialog>
</template>
