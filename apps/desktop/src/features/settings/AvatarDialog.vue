<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { X } from '@lucide/vue'
import {
  AVATAR_EMOJIS,
  avatarDescription,
  avatarFromFile,
  type UserAvatar
} from '../../shared/avatar'
import Button from '../../shared/components/ui/Button.vue'
import UserAvatarView from '../../shared/components/UserAvatar.vue'
import { cn } from '../../shared/lib/cn'

const props = defineProps<{
  open: boolean
  avatar: UserAvatar
  name: string
}>()

const emit = defineEmits<{
  close: []
  save: [avatar: UserAvatar]
}>()

const dialog = ref<HTMLDialogElement | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)
const draft = ref<UserAvatar>({ kind: 'initial' })
const error = ref<string | null>(null)
const processing = ref(false)

watch(
  () => props.open,
  async (open) => {
    if (open) {
      draft.value = { ...props.avatar }
      error.value = null
      processing.value = false
    }
    await nextTick()
    if (!dialog.value) return
    if (open && !dialog.value.open) dialog.value.showModal()
    else if (!open && dialog.value.open) dialog.value.close()
  },
  { immediate: true }
)

const selectedEmoji = ref<string | null>(null)
watch(
  draft,
  (value) => {
    selectedEmoji.value = value.kind === 'emoji' ? value.emoji : null
  },
  { immediate: true, deep: true }
)

function close(): void {
  emit('close')
}

function save(): void {
  emit('save', { ...draft.value })
}

function chooseEmoji(emoji: string): void {
  draft.value = { kind: 'emoji', emoji }
  error.value = null
}

function chooseDefault(): void {
  draft.value = { kind: 'initial' }
  error.value = null
}

function pickFile(): void {
  error.value = null
  fileInput.value?.click()
}

async function onFileChange(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  processing.value = true
  error.value = null
  try {
    draft.value = await avatarFromFile(file)
  } catch (caught) {
    const code = caught instanceof Error ? caught.message : ''
    error.value =
      code === 'IMAGE_TOO_LARGE'
        ? '图片太大了，请选择 8 MB 以内的图片。'
        : code === 'CANVAS_UNAVAILABLE'
          ? '当前环境无法处理图片，请换一张图片重试。'
          : '无法读取这张图片，请选择 PNG、JPG、WebP 或 GIF 图片。'
  } finally {
    processing.value = false
  }
}

function onDialogCancel(event: Event): void {
  event.preventDefault()
  close()
}

function onDialogClick(event: MouseEvent): void {
  if (event.target === dialog.value) close()
}
</script>

<template>
  <dialog
    ref="dialog"
    class="m-auto w-[min(460px,calc(100vw-2rem))] rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-0 text-[var(--text)] shadow-[var(--shadow-overlay)] backdrop:bg-black/35 backdrop:backdrop-blur-[2px]"
    aria-labelledby="avatar-dialog-title"
    @cancel="onDialogCancel"
    @close="emit('close')"
    @click="onDialogClick"
  >
    <div class="p-5">
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          <h2 id="avatar-dialog-title" class="m-0 text-[15px] font-semibold tracking-[-0.01em]">
            自定义头像
          </h2>
          <p class="mt-1 mb-0 text-[11.5px] leading-5 text-[var(--text-muted)]">
            选择表情、上传本地图片，或恢复默认字母头像。头像只保存在这台电脑。
          </p>
        </div>
        <button
          type="button"
          class="grid size-7 shrink-0 place-items-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
          aria-label="关闭"
          @click="close"
        >
          <X :size="15" aria-hidden="true" />
        </button>
      </div>

      <div
        class="mt-4 flex items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--panel-raised)] p-3"
      >
        <UserAvatarView :avatar="draft" :name="name" size="lg" />
        <div class="min-w-0 flex-1">
          <p class="m-0 text-[12.5px] font-medium">{{ avatarDescription(draft) }}</p>
          <p class="mt-0.5 mb-0 text-[11px] leading-5 text-[var(--text-muted)]">预览效果</p>
        </div>
        <Button variant="secondary" size="sm" :disabled="processing" @click="pickFile">
          {{ processing ? '处理中…' : '上传图片' }}
        </Button>
        <input
          ref="fileInput"
          class="hidden"
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          @change="onFileChange"
        />
      </div>

      <p
        v-if="error"
        class="mt-3 mb-0 rounded-lg border border-[color-mix(in_srgb,var(--danger)_25%,transparent)] bg-[var(--danger-soft)] px-3 py-2 text-[12px] text-[var(--danger)]"
        role="alert"
      >
        {{ error }}
      </p>

      <div class="mt-4">
        <p class="m-0 text-[12px] font-medium text-[var(--text-secondary)]">选择表情</p>
        <div class="mt-2 grid grid-cols-8 gap-1.5" role="radiogroup" aria-label="选择表情头像">
          <button
            v-for="emoji in AVATAR_EMOJIS"
            :key="emoji"
            type="button"
            role="radio"
            :aria-checked="selectedEmoji === emoji"
            :aria-label="`选择表情 ${emoji}`"
            :class="
              cn(
                'grid aspect-square place-items-center rounded-lg border text-[18px] transition-colors',
                selectedEmoji === emoji
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                  : 'border-[var(--border)] bg-[var(--panel-raised)] hover:bg-[var(--fill)]'
              )
            "
            @click="chooseEmoji(emoji)"
          >
            {{ emoji }}
          </button>
        </div>
      </div>

      <div class="mt-5 flex items-center justify-between gap-2">
        <button
          type="button"
          class="rounded-lg px-2 py-1.5 text-[12px] text-[var(--text-muted)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
          @click="chooseDefault"
        >
          恢复默认字母头像
        </button>
        <div class="flex gap-2">
          <Button variant="ghost" @click="close">取消</Button>
          <Button :disabled="processing" @click="save">保存头像</Button>
        </div>
      </div>
    </div>
  </dialog>
</template>
