<script setup lang="ts">
import { Check, Tag as TagIcon } from '@lucide/vue'
import { computed, nextTick, ref } from 'vue'
import type { Tag } from '../../shared/api'
import { cn } from '../../shared/lib/cn'
import { tagChipStyle } from '../../shared/lib/tag-color'
import { useAnchoredPanel } from '../../shared/lib/use-anchored-panel'

const props = withDefaults(
  defineProps<{
    modelValue: string[]
    tags: Tag[]
    ariaLabel?: string
    variant?: 'chip' | 'field'
  }>(),
  {
    ariaLabel: '标签',
    variant: 'field'
  }
)

const emit = defineEmits<{
  'update:modelValue': [value: string[]]
}>()

const trigger = ref<HTMLButtonElement | null>(null)
const panel = ref<HTMLElement | null>(null)
const { open, style, show, toggle, close } = useAnchoredPanel(trigger, panel, {
  minWidth: 220,
  maxHeight: 300
})

const selectedTags = computed(() =>
  props.tags.filter((tag) => props.modelValue.includes(tag.id))
)

async function openPanel(): Promise<void> {
  await show()
  await nextTick()
  panel.value?.focus()
}

function toggleTag(tag: Tag): void {
  const next = props.modelValue.includes(tag.id)
    ? props.modelValue.filter((id) => id !== tag.id)
    : [...props.modelValue, tag.id]
  emit('update:modelValue', next)
}

function onPanelKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    close()
    trigger.value?.focus()
  }
}
</script>

<template>
  <div
    :class="
      cn(
        'relative min-w-0',
        variant === 'chip' && 'inline-flex items-center rounded-full border border-[var(--border)] bg-[var(--panel)] text-[11px] text-[var(--text-secondary)]'
      )
    "
  >
    <button
      ref="trigger"
      type="button"
      :class="
        cn(
          'min-w-0 items-center gap-1.5 text-left transition-[border-color,box-shadow,background-color] focus:outline-none',
          variant === 'chip'
            ? 'inline-flex h-7 w-auto bg-transparent px-2.5 text-current'
            : 'flex min-h-[var(--row)] w-full flex-wrap gap-1 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 py-1 text-[length:var(--font-ui)] text-[var(--text)] shadow-[var(--shadow-xs)] hover:border-[var(--border-strong)] focus:border-[var(--accent)] focus:shadow-[0_0_0_3px_var(--accent-soft)]'
        )
      "
      :aria-label="ariaLabel"
      :aria-expanded="open"
      aria-haspopup="dialog"
      @click="toggle"
      @keydown.enter.prevent="openPanel"
      @keydown.space.prevent="openPanel"
    >
      <TagIcon :size="12" class="shrink-0 text-current" aria-hidden="true" />
      <template v-if="selectedTags.length > 0">
        <span
          v-for="tag in selectedTags.slice(0, variant === 'chip' ? 2 : 4)"
          :key="tag.id"
          class="inline-flex max-w-[110px] items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10.5px]"
          :style="tagChipStyle(tag.color)"
        >
          <span class="size-1.5 shrink-0 rounded-full" :style="{ backgroundColor: tag.color }" />
          <span class="truncate">{{ tag.name }}</span>
        </span>
        <span
          v-if="selectedTags.length > (variant === 'chip' ? 2 : 4)"
          class="shrink-0 text-[10px] text-[var(--text-muted)]"
        >
          +{{ selectedTags.length - (variant === 'chip' ? 2 : 4) }}
        </span>
      </template>
      <span v-else class="text-[var(--text-muted)]">标签</span>
    </button>

    <Teleport to="body">
      <div
        v-if="open"
        ref="panel"
        :style="style"
        class="max-h-[300px] overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--panel-raised)] p-1 shadow-[var(--shadow-overlay)] outline-none"
        role="dialog"
        tabindex="-1"
        aria-label="选择标签"
        @keydown="onPanelKeydown"
      >
        <p
          v-if="tags.length === 0"
          class="m-0 px-2.5 py-2 text-[11px] text-[var(--text-muted)]"
        >
          还没有标签，先在左侧标签区新建。
        </p>
        <button
          v-for="tag in tags"
          :key="tag.id"
          type="button"
          class="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
          :aria-pressed="modelValue.includes(tag.id)"
          @click="toggleTag(tag)"
        >
          <span class="size-2.5 shrink-0 rounded-full" :style="{ backgroundColor: tag.color }" />
          <span class="min-w-0 flex-1 truncate">{{ tag.name }}</span>
          <Check
            v-if="modelValue.includes(tag.id)"
            :size="13"
            class="shrink-0 text-[var(--accent)]"
            aria-hidden="true"
          />
        </button>
      </div>
    </Teleport>
  </div>
</template>
