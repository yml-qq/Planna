<script setup lang="ts">
import { Bell, Check, Circle, Loader2, Plus, Trash2, X } from '@lucide/vue'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import type { Step, StepUpdate, Tag, Task, TaskList, TaskUpdate } from '../../api'
import DropdownSelect from '../../shared/components/ui/DropdownSelect.vue'
import Input from '../../shared/components/ui/Input.vue'
import { listColor } from '../../shared/lib/list-color'
import { localDateInZone, taskTodoDate } from '../../task-views'
import SchedulePicker from './SchedulePicker.vue'
import TagPicker from '../tags/TagPicker.vue'
import PriorityPicker from './PriorityPicker.vue'
import TimePicker from './TimePicker.vue'

const props = defineProps<{
  task: Task
  lists: TaskList[]
  tags: Tag[]
  tagIds: string[]
  steps: Step[]
  stepLoading: boolean
  stepError: string
  error: string
  narrow: boolean
  width?: number
}>()

const emit = defineEmits<{
  update: [patch: TaskUpdate]
  addStep: [title: string]
  setTags: [tagIds: string[]]
  toggleStep: [step: Step]
  updateStep: [step: Step, patch: StepUpdate]
  deleteStep: [step: Step]
  delete: []
  close: []
}>()

const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
const title = ref('')
const description = ref('')
const priority = ref(0)
const listId = ref('')
const schedule = ref<{ date: string; startAt: string | null; dueAt: string | null }>({
  date: '',
  startAt: null,
  dueAt: null
})
const reminder = ref('')
const newStep = ref('')
let titleTimer: ReturnType<typeof setTimeout> | undefined
let descriptionTimer: ReturnType<typeof setTimeout> | undefined

const completedSteps = computed(() => props.steps.filter((step) => step.isDone).length)
const stepProgress = computed(() =>
  props.steps.length === 0 ? 0 : Math.round((completedSteps.value / props.steps.length) * 100)
)

const listOptions = computed<TaskList[]>(() => {
  const custom = props.lists.filter((list) => list.kind === 'custom')
  const byOrder = (left: TaskList, right: TaskList): number =>
    left.sortOrder - right.sortOrder || left.name.localeCompare(right.name, 'zh')
  const ordered: TaskList[] = []
  for (const parent of custom.filter((list) => list.parentId === null).sort(byOrder)) {
    ordered.push(parent)
    ordered.push(...custom.filter((list) => list.parentId === parent.id).sort(byOrder))
  }
  for (const list of custom) {
    if (!ordered.some((candidate) => candidate.id === list.id)) ordered.push(list)
  }
  const options = [...props.lists.filter((list) => list.kind === 'inbox'), ...ordered]
  if (!options.some((list) => list.id === props.task.listId)) {
    options.push({
      id: props.task.listId,
      name: '未知清单',
      kind: 'custom',
      version: 1,
      description: '',
      color: null,
      icon: null,
      parentId: null,
      layout: 'list',
      sortOrder: 0
    })
  }
  if (options.length === 0) {
    options.push({
      id: 'list-inbox',
      name: '收集箱',
      kind: 'inbox',
      version: 1,
      description: '',
      color: null,
      icon: null,
      parentId: null,
      layout: 'list',
      sortOrder: 0
    })
  }
  return options
})

function listLabel(list: TaskList): string {
  return list.parentId ? `— ${list.name}` : list.name
}

const selectOptions = computed(() =>
  listOptions.value.map((list) => ({
    value: list.id,
    label: listLabel(list),
    swatch: list.kind === 'custom' ? list.color ?? listColor(list.id) : list.color
  }))
)

function toLocalTime(value: string | null): string {
  if (!value) return ''
  const instant = new Date(value)
  if (Number.isNaN(instant.getTime())) return ''
  return `${String(instant.getHours()).padStart(2, '0')}:${String(instant.getMinutes()).padStart(2, '0')}`
}

function combine(date: string, time: string): string | null {
  const [year, month, day] = date.split('-').map(Number)
  const [hour, minute] = time.split(':').map(Number)
  if (!year || !month || !day || !Number.isInteger(hour) || !Number.isInteger(minute)) return null
  return new Date(year, month - 1, day, hour, minute, 0, 0).toISOString()
}

function syncFromTask(task: Task): void {
  title.value = task.title
  description.value = task.description
  priority.value = task.priority
  listId.value = task.listId
  schedule.value = {
    date: taskTodoDate(task, timeZone) ?? '',
    startAt: task.startAt,
    dueAt: task.dueAt
  }
  reminder.value =
    schedule.value.date === '' && schedule.value.dueAt === null
      ? ''
      : toLocalTime(task.reminderAt ?? null)
}

watch(
  () => props.task.id,
  () => syncFromTask(props.task),
  { immediate: true }
)

function clearTitleTimer(): void {
  if (titleTimer !== undefined) {
    clearTimeout(titleTimer)
    titleTimer = undefined
  }
}

function saveTitle(): void {
  clearTitleTimer()
  const trimmed = title.value.trim()
  if (trimmed.length === 0) {
    title.value = props.task.title
    return
  }
  if (trimmed !== props.task.title) emit('update', { title: trimmed })
}

function scheduleTitleSave(): void {
  clearTitleTimer()
  titleTimer = setTimeout(saveTitle, 600)
}

function clearDescriptionTimer(): void {
  if (descriptionTimer !== undefined) {
    clearTimeout(descriptionTimer)
    descriptionTimer = undefined
  }
}

function saveDescription(): void {
  clearDescriptionTimer()
  if (description.value.length > 20000) {
    description.value = description.value.slice(0, 20000)
  }
  if (description.value !== props.task.description) {
    emit('update', { description: description.value })
  }
}

function scheduleDescriptionSave(): void {
  clearDescriptionTimer()
  descriptionTimer = setTimeout(saveDescription, 600)
}

onBeforeUnmount(() => {
  clearTitleTimer()
  clearDescriptionTimer()
})

function onPriority(value: number): void {
  priority.value = value
  emit('update', { priority: value })
}

function onList(value: string): void {
  listId.value = value
  emit('update', { listId: value })
}

function reminderDate(): string {
  if (schedule.value.startAt !== null && schedule.value.dueAt !== null) {
    return localDateInZone(new Date(schedule.value.dueAt), timeZone)
  }
  return schedule.value.date
}

function onSchedule(value: {
  date: string
  startAt: string | null
  dueAt: string | null
}): void {
  schedule.value = value
  if (value.date === '' && value.startAt === null && value.dueAt === null) {
    reminder.value = ''
    emit('update', {
      allDay: false,
      dueLocalDate: null,
      startAt: null,
      dueAt: null,
      reminderAt: null
    })
    return
  }
  const hasRange = value.startAt !== null && value.dueAt !== null
  const hasTime = value.dueAt !== null
  if (reminder.value === '') {
    emit('update', {
      allDay: !hasTime,
      dueLocalDate: hasTime ? null : value.date || null,
      startAt: value.startAt,
      dueAt: value.dueAt
    })
    return
  }
  const date =
    hasRange && value.dueAt ? localDateInZone(new Date(value.dueAt), timeZone) : value.date
  const reminderAt = combine(date, reminder.value)
  emit('update', {
    allDay: !hasTime,
    dueLocalDate: hasTime ? null : value.date || null,
    startAt: value.startAt,
    dueAt: value.dueAt,
    reminderAt
  })
}

function submitStep(): void {
  const title = newStep.value.trim()
  if (title === '' || props.stepLoading) return
  emit('addStep', title)
  newStep.value = ''
}

function onReminder(value: string): void {
  reminder.value = value
  if (value === '') {
    emit('update', { reminderAt: null })
    return
  }
  const date = reminderDate()
  if (date === '') return
  const reminderAt = combine(date, value)
  if (reminderAt !== null) emit('update', { reminderAt })
}

function stepReminderTime(step: Step): string {
  return toLocalTime(step.reminderAt)
}

function onStepReminder(step: Step, value: string): void {
  if (value === '') {
    emit('updateStep', step, { reminderAt: null })
    return
  }
  const date = reminderDate()
  if (date === '') return
  const reminderAt = combine(date, value)
  if (reminderAt !== null) emit('updateStep', step, { reminderAt })
}
</script>

<template>
  <aside
    :class="[
      'min-h-0 overflow-y-auto bg-[var(--panel-raised)]',
      narrow ? 'w-full' : 'h-full shrink-0'
    ]"
    :style="narrow ? undefined : { width: `${width ?? 480}px` }"
    aria-labelledby="task-detail-title"
  >
    <div
      class="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--panel-raised)] px-4 py-2.5"
      data-tauri-drag-region="deep"
    >
      <div class="flex min-w-0 flex-1 items-center gap-2">
        <Input
          id="task-detail-title"
          v-model="title"
          class="h-8 min-w-0 flex-1 border-0 bg-transparent px-1 text-[15px] font-semibold tracking-[-0.01em] shadow-none hover:bg-[var(--fill)] focus:border-transparent focus:bg-[var(--fill)] focus:shadow-none"
          type="text"
          maxlength="500"
          aria-label="任务标题"
          autocomplete="off"
          @input="scheduleTitleSave"
          @blur="saveTitle"
          @keydown.enter.prevent="saveTitle"
        />
        <span
          class="shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-medium"
          :class="
            task.status === 'done'
              ? 'bg-[var(--success-soft)] text-[var(--success)]'
              : 'bg-[var(--fill)] text-[var(--text-muted)]'
          "
        >
          {{ task.status === 'done' ? '已完成' : '待办' }}
        </span>
      </div>
      <button
        type="button"
        class="grid size-6 shrink-0 place-items-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
        aria-label="关闭详情"
        @click="emit('close')"
      >
        <X :size="15" aria-hidden="true" />
      </button>
    </div>

    <div class="grid gap-4 p-4">
      <label class="grid gap-1.5">
        <span class="text-[11px] font-medium text-[var(--text-muted)]">描述</span>
        <textarea
          v-model="description"
          rows="3"
          maxlength="20000"
          class="min-h-[72px] w-full min-w-0 resize-y rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 py-2 text-[12px] leading-5 text-[var(--text)] shadow-[var(--shadow-xs)] transition-[border-color,box-shadow] placeholder:text-[var(--text-muted)] hover:border-[var(--border-strong)] focus:border-[var(--accent)] focus:shadow-[0_0_0_3px_var(--accent-soft)] focus:outline-none"
          placeholder="补充任务背景、目标或备注…"
          aria-label="任务描述"
          @input="scheduleDescriptionSave"
          @blur="saveDescription"
        />
      </label>

      <div class="grid gap-1.5">
        <span class="text-[11px] font-medium text-[var(--text-muted)]">优先级</span>
        <PriorityPicker :model-value="priority" @update:model-value="onPriority" />
      </div>

      <div class="grid gap-1.5">
        <span class="text-[11px] font-medium text-[var(--text-muted)]">清单</span>
        <DropdownSelect
          :model-value="listId"
          :options="selectOptions"
          aria-label="清单"
          @update:model-value="onList"
        />
      </div>

      <div class="grid gap-1.5">
        <span class="text-[11px] font-medium text-[var(--text-muted)]">标签</span>
        <TagPicker
          :model-value="tagIds"
          :tags="tags"
          aria-label="任务标签"
          @update:model-value="emit('setTags', $event)"
        />
      </div>

      <div class="grid grid-cols-2 gap-3">
        <div
          class="grid gap-1.5"
          :class="schedule.startAt !== null && schedule.dueAt !== null ? 'col-span-2' : ''"
        >
          <span class="text-[11px] font-medium text-[var(--text-muted)]">日期</span>
          <SchedulePicker
            :date="schedule.date"
            :start-at="schedule.startAt"
            :due-at="schedule.dueAt"
            aria-label="任务日期"
            @change="onSchedule"
          />
        </div>
        <div class="grid gap-1.5">
          <span class="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-muted)]">
            <Bell :size="11" aria-hidden="true" />
            提醒
          </span>
          <TimePicker
            :model-value="reminder"
            :disabled="schedule.date === '' && schedule.dueAt === null"
            :placeholder="
              schedule.date === '' && schedule.dueAt === null ? '先选日期' : '选择时间'
            "
            aria-label="提醒时间"
            @update:model-value="onReminder"
          />
        </div>
      </div>
      <section class="grid gap-2 border-t border-[var(--border)] pt-3">
        <div class="flex items-center gap-2">
          <span class="text-[11px] font-medium text-[var(--text-muted)]">子任务</span>
          <span
            class="rounded-md bg-[var(--fill)] px-1.5 py-0.5 text-[10.5px] tabular-nums text-[var(--text-muted)]"
          >
            {{ completedSteps }}/{{ steps.length }}
          </span>
          <Loader2 v-if="stepLoading" class="animate-spin text-[var(--text-soft)]" :size="11" aria-hidden="true" />
          <div v-if="steps.length > 0" class="ml-auto h-1 w-16 overflow-hidden rounded-full bg-[var(--fill)]">
            <div
              class="h-full rounded-full bg-[var(--accent)] transition-[width] duration-200"
              :style="{ width: `${stepProgress}%` }"
            />
          </div>
        </div>

        <ul v-if="steps.length > 0" class="m-0 flex list-none flex-col gap-0.5 p-0">
          <li
            v-for="step in steps"
            :key="step.id"
            class="group/step flex items-center gap-2 rounded-lg px-1.5 py-1 transition-colors hover:bg-[var(--fill)]"
          >
            <button
              type="button"
              class="grid size-5 shrink-0 place-items-center rounded-full transition-colors hover:bg-[var(--fill-strong)]"
              :aria-label="step.isDone ? '标记子任务为未完成' : '标记子任务为已完成'"
              :aria-pressed="step.isDone"
              @click="emit('toggleStep', step)"
            >
              <span
                v-if="step.isDone"
                class="grid size-[15px] place-items-center rounded-full bg-[var(--success)] text-white"
              >
                <Check :size="9" :stroke-width="3" aria-hidden="true" />
              </span>
              <Circle v-else :size="15" class="text-[var(--text-soft)]" aria-hidden="true" />
            </button>
            <span
              class="min-w-0 flex-1 truncate text-[12px] leading-5"
              :class="step.isDone ? 'text-[var(--text-muted)] line-through' : 'text-[var(--text)]'"
            >
              {{ step.title }}
            </span>
            <TimePicker
              :model-value="stepReminderTime(step)"
              variant="icon"
              class="shrink-0"
              :disabled="reminderDate() === ''"
              :placeholder="reminderDate() === '' ? '先给任务设置日期' : '设置提醒'"
              :aria-label="`子任务提醒：${step.title}`"
              @update:model-value="onStepReminder(step, $event)"
            />
            <button
              type="button"
              class="grid size-5 shrink-0 place-items-center rounded-md text-[var(--text-soft)] opacity-0 transition-[opacity,background-color,color] group-hover/step:opacity-100 hover:bg-[var(--fill-strong)] hover:text-[var(--danger)] focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
              aria-label="删除子任务"
              @click="emit('deleteStep', step)"
            >
              <Trash2 :size="12" aria-hidden="true" />
            </button>
          </li>
        </ul>

        <div class="relative">
          <Plus
            class="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[var(--text-soft)]"
            :size="13"
            aria-hidden="true"
          />
          <Input
            v-model="newStep"
            class="h-8 pl-8 text-[12px]"
            type="text"
            maxlength="500"
            placeholder="添加子任务，按 Enter"
            aria-label="添加子任务"
            @keydown.enter.prevent="submitStep"
          />
        </div>
        <p v-if="stepError" class="m-0 text-[10.5px] text-[var(--danger)]" role="alert">
          {{ stepError }}
        </p>
      </section>

      <p
        v-if="error"
        class="m-0 rounded-lg border border-[color-mix(in_srgb,var(--danger)_25%,transparent)] bg-[var(--danger-soft)] px-3 py-2 text-[11px] text-[var(--danger)]"
        role="alert"
      >
        {{ error }}
      </p>

      <div class="border-t border-[var(--border)] pt-3">
        <button
          type="button"
          class="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-[color-mix(in_srgb,var(--danger)_25%,transparent)] bg-[var(--panel)] text-[12px] font-medium text-[var(--danger)] shadow-[var(--shadow-xs)] transition-colors hover:bg-[var(--danger-soft)]"
          @click="emit('delete')"
        >
          <Trash2 :size="13" aria-hidden="true" />
          删除任务
        </button>
      </div>
    </div>
  </aside>
</template>
