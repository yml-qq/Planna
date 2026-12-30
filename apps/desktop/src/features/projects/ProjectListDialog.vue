<script setup lang="ts">
import { CalendarDays, Hash, LayoutGrid, List, Table2, X } from '@lucide/vue'
import { onClickOutside } from '@vueuse/core'
import { computed, nextTick, ref, watch, type Component } from 'vue'
import type { CreateProjectListInput, ProjectListLayout, TaskList } from '../../shared/api'
import Button from '../../shared/components/ui/Button.vue'
import { cn } from '../../shared/lib/cn'
import Input from '../../shared/components/ui/Input.vue'
import Select from '../../shared/components/ui/Select.vue'
import {
  LIST_ICON_OPTIONS,
  listIconComponent
} from '../../shared/lib/list-icon'

const props = withDefaults(
  defineProps<{
    open: boolean
    parents: TaskList[]
    list?: TaskList | null
    busy?: boolean
    error?: string | null
  }>(),
  { list: null, busy: false, error: null }
)

const emit = defineEmits<{
  close: []
  save: [input: Omit<CreateProjectListInput, 'id'>]
}>()

const dialog = ref<HTMLDialogElement | null>(null)
const nameInput = ref<{ focus: () => void } | null>(null)
const name = ref('')
const description = ref('')
const color = ref<string | null>(null)
const icon = ref<string | null>(null)
const iconOpen = ref(false)
const iconPicker = ref<HTMLElement | null>(null)
const parentId = ref('')
const layout = ref<ProjectListLayout>('list')
const themeColor = ref('#D63B3F')
const COLORS = ['#3B82F6', '#8B5CF6', '#10B981', '#F59E0B', '#EC4899', '#EF4444']
const title = computed(() => (props.list ? '编辑项目清单' : '新建项目清单'))
const subtitle = computed(() =>
  props.list
    ? '修改名称、图标、描述、颜色、父级或布局。'
    : '用一个颜色、图标和布局区分不同的项目；父级项目可留空。'
)
const iconColor = computed(() => color.value ?? themeColor.value)
const iconComponent = computed(() => listIconComponent(icon.value))
const selectedIconLabel = computed(() => {
  if (icon.value === null) return '默认 #'
  return LIST_ICON_OPTIONS.find((option) => option.name === icon.value)?.label ?? '默认 #'
})

onClickOutside(iconPicker, () => {
  iconOpen.value = false
})
const submitLabel = computed(() => (props.list ? '保存修改' : '创建项目清单'))
const swatches = computed(() => {
  const values = [themeColor.value, ...COLORS]
  if (color.value && !values.includes(color.value)) values.unshift(color.value)
  return [...new Set(values)]
})
const LAYOUTS: Array<{ value: ProjectListLayout; label: string; icon: Component }> = [
  { value: 'list', label: '列表', icon: List },
  { value: 'table', label: '表格', icon: Table2 },
  { value: 'card', label: '卡片', icon: LayoutGrid },
  { value: 'calendar', label: '日历', icon: CalendarDays }
]
function resolveThemeColor(): string {
  if (typeof document === 'undefined') return '#D63B3F'
  const value = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()
  return /^#[0-9a-fA-F]{6}$/.test(value) ? value : '#D63B3F'
}

const errorText = computed(() => {
  switch (props.error) {
    case 'INVALID_LIST':
      return '请检查名称、描述和布局。'
    case 'INVALID_LIST_PARENT':
      return '父级项目不可用，请重新选择。'
    case 'LIST_ID_CONFLICT':
      return '这个项目清单已经存在。'
    case 'LIST_HAS_CHILDREN':
      return '该项目下还有子项目，不能移动或删除。'
    case 'LIST_SAVE_FAILED':
      return '项目清单没有保存成功，请再试一次。'
    default:
      return ''
  }
})

watch(
  () => props.open,
  async (open) => {
    await nextTick()
    if (!dialog.value) return
    if (open) {
      if (!dialog.value.open) dialog.value.showModal()
      themeColor.value = resolveThemeColor()
      name.value = props.list?.name ?? ''
      description.value = props.list?.description ?? ''
      color.value = props.list?.color ?? themeColor.value
      icon.value = props.list?.icon ?? null
      iconOpen.value = false
      parentId.value = props.list?.parentId ?? ''
      layout.value = props.list?.layout ?? 'list'
      await nextTick()
      nameInput.value?.focus()
    } else {
      if (dialog.value.open) dialog.value.close()
      iconOpen.value = false
    }
  },
  { immediate: true }
)

function onCancel(event: Event): void {
  event.preventDefault()
  emit('close')
}

function submit(): void {
  if (name.value.trim() === '' || props.busy) return
  emit('save', {
    name: name.value.trim(),
    description: description.value.trim(),
    color: color.value,
    icon: icon.value,
    parentId: parentId.value || null,
    layout: layout.value
  })
}
</script>

<template>
  <dialog
    ref="dialog"
    class="m-auto w-[min(540px,calc(100vw-2rem))] rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-0 text-[var(--text)] shadow-[var(--shadow-overlay)] backdrop:bg-black/35 backdrop:backdrop-blur-[2px]"
    aria-modal="true"
    aria-labelledby="project-dialog-title"
    @cancel="onCancel"
    @close="emit('close')"
  >
    <form class="grid gap-4 p-5" @submit.prevent="submit">
      <div class="flex items-start justify-between gap-3">
        <div>
          <h2 id="project-dialog-title" class="m-0 text-[15px] font-semibold tracking-[-0.01em]">
            {{ title }}
          </h2>
          <p class="mt-1 mb-0 text-[12px] leading-5 text-[var(--text-muted)]">
            {{ subtitle }}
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

      <div class="grid gap-1.5">
        <label
          for="project-list-name"
          class="text-[11px] font-medium text-[var(--text-muted)]"
        >
          名称
        </label>
        <div ref="iconPicker" class="relative">
          <button
            type="button"
            class="absolute top-1/2 left-[3px] z-[1] grid size-[26px] -translate-y-1/2 place-items-center rounded-md text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,0.18),var(--shadow-xs)] transition-[filter,box-shadow] hover:brightness-105 focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--panel)] focus-visible:outline-none"
            :style="{ backgroundColor: iconColor }"
            aria-label="选择项目图标"
            aria-haspopup="dialog"
            :aria-expanded="iconOpen"
            @click="iconOpen = !iconOpen"
          >
            <component :is="iconComponent" :size="14" aria-hidden="true" />
          </button>
          <Input
            id="project-list-name"
            ref="nameInput"
            v-model="name"
            class="pl-10"
            type="text"
            maxlength="120"
            placeholder="例如：产品发布、毕业论文"
            autocomplete="off"
            @focus="iconOpen = false"
          />

          <div
            v-if="iconOpen"
            class="absolute top-full left-0 z-30 mt-1.5 w-[min(340px,calc(100vw-3rem))] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--panel-raised)] shadow-[var(--shadow-overlay)]"
            role="dialog"
            aria-label="选择项目图标"
          >
            <div
              class="flex items-center justify-between gap-2 border-b border-[var(--border)] px-3 py-2"
            >
              <span class="text-[11px] font-medium text-[var(--text)]">项目图标</span>
              <button
                type="button"
                class="grid size-6 place-items-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
                aria-label="关闭图标选择"
                @click="iconOpen = false"
              >
                <X :size="13" aria-hidden="true" />
              </button>
            </div>

            <div class="max-h-[min(260px,50vh)] overflow-y-auto p-2.5">
              <div class="grid grid-cols-8 gap-1">
                <button
                  type="button"
                  class="grid size-8 place-items-center rounded-lg border border-transparent text-[var(--text-muted)] transition-colors hover:border-[var(--border)] hover:bg-[var(--fill)] hover:text-[var(--text)]"
                  :class="
                    icon === null &&
                    'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                  "
                  aria-label="默认井号"
                  title="默认 #"
                  :aria-pressed="icon === null"
                  @click="icon = null; iconOpen = false"
                >
                  <Hash :size="15" aria-hidden="true" />
                </button>
                <button
                  v-for="option in LIST_ICON_OPTIONS"
                  :key="option.name"
                  type="button"
                  class="grid size-8 place-items-center rounded-lg border border-transparent text-[var(--text-secondary)] transition-colors hover:border-[var(--border)] hover:bg-[var(--fill)] hover:text-[var(--text)]"
                  :class="
                    icon === option.name &&
                    'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                  "
                  :aria-label="option.label"
                  :title="option.label"
                  :aria-pressed="icon === option.name"
                  @click="icon = option.name; iconOpen = false"
                >
                  <component :is="option.icon" :size="15" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div
              class="flex items-center gap-2 border-t border-[var(--border)] px-3 py-2"
            >
              <span
                class="size-1.5 shrink-0 rounded-full"
                :style="{ backgroundColor: iconColor }"
                aria-hidden="true"
              />
              <span class="text-[10.5px] text-[var(--text-muted)]">
                当前：{{ selectedIconLabel }}
              </span>
            </div>
          </div>
        </div>
      </div>

      <label class="grid gap-1.5">
        <span class="text-[11px] font-medium text-[var(--text-muted)]">描述</span>
        <textarea
          v-model="description"
          class="min-h-[76px] w-full resize-y rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 py-2 text-[length:var(--font-ui)] leading-5 text-[var(--text)] shadow-[var(--shadow-xs)] transition-[border-color,box-shadow] placeholder:text-[var(--text-muted)] hover:border-[var(--border-strong)] focus:border-[var(--accent)] focus:shadow-[0_0_0_3px_var(--accent-soft)] focus:outline-none focus-visible:outline-none"
          maxlength="2000"
          placeholder="这个项目要解决什么？可选"
        />
      </label>

      <div class="grid gap-2">
        <span class="text-[11px] font-medium text-[var(--text-muted)]">颜色（可选）</span>
        <div class="flex flex-wrap items-center gap-2">
          <button
            type="button"
            :class="
              cn(
                'flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[11px] transition-colors',
                color === null
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'border-[var(--border)] bg-[var(--panel)] text-[var(--text-muted)] hover:bg-[var(--fill)]'
              )
            "
            :aria-pressed="color === null"
            @click="color = null"
          >
            无
          </button>
          <button
            v-for="swatch in swatches"
            :key="swatch"
            type="button"
            class="size-7 rounded-full border-2 border-transparent transition-transform hover:scale-105"
            :class="color === swatch && 'ring-2 ring-[var(--text)] ring-offset-2 ring-offset-[var(--panel)]'"
            :style="{ backgroundColor: swatch }"
            :aria-label="swatch === themeColor ? '主题色' : `颜色 ${swatch}`"
            :aria-pressed="color === swatch"
            @click="color = color === swatch ? null : swatch"
          />
        </div>
      </div>

      <label class="grid gap-1.5">
        <span class="text-[11px] font-medium text-[var(--text-muted)]">父级项目（可选）</span>
        <Select v-model="parentId" aria-label="父级项目">
          <option value="">无父级项目</option>
          <option v-for="parent in parents" :key="parent.id" :value="parent.id">
            {{ parent.name }}
          </option>
        </Select>
      </label>

      <div class="grid gap-2">
        <span class="text-[11px] font-medium text-[var(--text-muted)]">布局</span>
        <div class="grid grid-cols-4 gap-2" role="group" aria-label="布局">
          <button
            v-for="option in LAYOUTS"
            :key="option.value"
            type="button"
            class="flex flex-col items-center gap-1.5 rounded-lg border px-2 py-2.5 text-[11px] transition-colors"
            :class="
              layout === option.value
                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'border-[var(--border)] bg-[var(--panel)] text-[var(--text-secondary)] hover:bg-[var(--fill)]'
            "
            :aria-pressed="layout === option.value"
            @click="layout = option.value"
          >
            <component :is="option.icon" :size="16" aria-hidden="true" />
            {{ option.label }}
          </button>
        </div>
      </div>

      <p
        v-if="errorText"
        class="m-0 rounded-lg border border-[color-mix(in_srgb,var(--danger)_25%,transparent)] bg-[var(--danger-soft)] px-3 py-2 text-[12px] text-[var(--danger)]"
        role="alert"
      >
        {{ errorText }}
      </p>

      <div class="flex justify-end gap-2 border-t border-[var(--border)] pt-3">
        <Button variant="ghost" type="button" @click="emit('close')">取消</Button>
        <Button type="submit" :disabled="busy || name.trim() === ''">
          {{ busy ? '保存中…' : submitLabel }}
        </Button>
      </div>
    </form>
  </dialog>
</template>