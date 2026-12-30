<script setup lang="ts">
import { CornerDownLeft, Search } from '@lucide/vue'
import { useMediaQuery } from '@vueuse/core'
import { motion } from 'motion-v'
import { computed, nextTick, ref, watch } from 'vue'
import { DialogContent, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui'
import { filterCommands, nextCommandIndex, type CommandEntry } from '../command'
import { cn } from '../lib/cn'
import Kbd from './ui/Kbd.vue'

const props = defineProps<{
  open: boolean
  items: CommandEntry[]
}>()

const emit = defineEmits<{
  close: []
  select: [id: string]
}>()

const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)')
const query = ref('')
const active = ref(0)
const input = ref<HTMLInputElement | null>(null)
const list = ref<HTMLElement | null>(null)
let returnFocus: HTMLElement | null = null

const filtered = computed(() => filterCommands(props.items, query.value))
const groups = computed(() => {
  const result: Array<{ label: string; items: Array<{ item: CommandEntry; index: number }> }> = []
  filtered.value.forEach((item, index) => {
    const label = item.group ?? ''
    const last = result.at(-1)
    if (last && last.label === label) last.items.push({ item, index })
    else result.push({ label, items: [{ item, index }] })
  })
  return result
})
const openModel = computed({
  get: () => props.open,
  set: (value: boolean) => {
    if (!value) emit('close')
  }
})

watch(
  () => props.open,
  async (open) => {
    if (open) {
      const current = document.activeElement
      returnFocus = current instanceof HTMLElement ? current : null
      query.value = ''
      active.value = 0
      await nextTick()
      input.value?.focus()
      return
    }
    const target = returnFocus
    returnFocus = null
    if (!target?.isConnected) return
    await nextTick()
    target.focus()
  }
)

watch(query, () => {
  active.value = 0
})

watch(active, async () => {
  await nextTick()
  list.value?.querySelector<HTMLElement>('[data-active="true"]')?.scrollIntoView({ block: 'nearest' })
})

function move(delta: number): void {
  active.value = nextCommandIndex(active.value, filtered.value.length, delta)
}

function choose(id: string): void {
  emit('select', id)
  emit('close')
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    move(1)
  } else if (event.key === 'ArrowUp') {
    event.preventDefault()
    move(-1)
  } else if (event.key === 'Enter') {
    event.preventDefault()
    const item = filtered.value[active.value]
    if (item) choose(item.id)
  }
}
</script>

<template>
  <DialogRoot v-model:open="openModel">
    <DialogPortal>
      <DialogOverlay class="fixed inset-0 z-40 bg-black/25 backdrop-blur-[2px]" />
      <DialogContent
        class="fixed inset-x-0 top-[11vh] z-50 mx-auto w-[min(600px,calc(100vw-2rem))] outline-none"
        @keydown="onKeydown"
      >
        <component
          :is="reducedMotion ? 'div' : motion.div"
          class="overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--panel)] shadow-[var(--shadow-overlay)]"
          :initial="reducedMotion ? undefined : { opacity: 0, y: 6, scale: 0.985 }"
          :animate="reducedMotion ? undefined : { opacity: 1, y: 0, scale: 1 }"
          :transition="reducedMotion ? undefined : { duration: 0.16, ease: [0.16, 1, 0.3, 1] }"
        >
          <DialogTitle class="sr-only">命令</DialogTitle>
          <label class="flex h-[52px] items-center gap-3 border-b border-[var(--border)] px-4">
            <Search class="shrink-0 text-[var(--text-muted)]" :size="18" aria-hidden="true" />
            <input
              ref="input"
              v-model="query"
              class="h-full w-full min-w-0 border-0 bg-transparent text-[15px] tracking-[-0.01em] text-[var(--text)] outline-none placeholder:text-[var(--text-muted)]"
              type="search"
              placeholder="搜索任务、清单或模块…"
              aria-label="搜索任务、清单或模块"
            />
            <Kbd>Esc</Kbd>
          </label>
          <ul ref="list" class="max-h-[min(400px,55vh)] overflow-y-auto p-2" role="listbox" aria-label="命令">
            <template v-for="group in groups" :key="group.label">
              <li
                v-if="group.label"
                class="px-2 pt-2 pb-1 text-[11px] font-medium text-[var(--text-muted)]"
                role="presentation"
              >
                {{ group.label }}
              </li>
              <li v-for="entry in group.items" :key="entry.item.id">
                <button
                  type="button"
                  :data-active="entry.index === active"
                  :class="
                    cn(
                      'flex h-9 w-full items-center gap-2.5 rounded-lg px-2 text-left transition-colors duration-100',
                      entry.index === active
                        ? 'bg-[var(--selection)] text-[var(--text)]'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--fill)] hover:text-[var(--text)]'
                    )
                  "
                  role="option"
                  :aria-selected="entry.index === active"
                  @mouseenter="active = entry.index"
                  @click="choose(entry.item.id)"
                >
                  <span
                    :class="
                      cn(
                        'grid size-6 shrink-0 place-items-center rounded-md border transition-colors',
                        entry.index === active
                          ? 'border-transparent bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'border-[var(--border)] bg-[var(--panel-raised)] text-[var(--text-muted)]'
                      )
                    "
                    aria-hidden="true"
                  >
                    <component :is="entry.item.icon" v-if="entry.item.icon" :size="14" />
                    <span v-else class="size-1 rounded-full bg-current" />
                  </span>
                  <span class="min-w-0 flex-1 truncate text-[13px]">{{ entry.item.label }}</span>
                  <span class="shrink-0 text-[11px] text-[var(--text-muted)]">{{ entry.item.hint }}</span>
                  <CornerDownLeft
                    v-if="entry.index === active"
                    class="shrink-0 text-[var(--text-soft)]"
                    :size="13"
                    aria-hidden="true"
                  />
                </button>
              </li>
            </template>
            <li v-if="filtered.length === 0" class="grid justify-items-center gap-1 px-3 py-10 text-center">
              <p class="m-0 text-[13px] font-medium text-[var(--text-secondary)]">没有匹配的命令</p>
              <p class="m-0 text-[12px] text-[var(--text-muted)]">试试任务标题、清单名或模块名。</p>
            </li>
          </ul>
          <div
            class="flex items-center gap-3 border-t border-[var(--border)] bg-[var(--panel-raised)] px-3.5 py-2 text-[11px] text-[var(--text-muted)]"
          >
            <span class="inline-flex items-center gap-1"><Kbd>↑</Kbd><Kbd>↓</Kbd> 选择</span>
            <span class="inline-flex items-center gap-1"><Kbd>↵</Kbd> 打开</span>
            <span class="ml-auto inline-flex items-center gap-1"><Kbd>Esc</Kbd> 关闭</span>
          </div>
        </component>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>