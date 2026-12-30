<script setup lang="ts">
import {
  ChevronRight,
  Moon,
  Plus,
  Sun
} from '@lucide/vue'
import { useMediaQuery } from '@vueuse/core'
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { menuIcon, MODULE_ICONS } from './app/icons'
import {
  groupMenu,
  isModuleId,
  PRIMARY_MODULES,
  SETTINGS_MODULE,
  staticMenu,
  TASK_WORKBENCH,
  taskMenu,
  type ModuleId
} from './app/navigation'
import type { CreateProjectListInput, TaskList, UpdateProjectListInput } from './api'
import { useShellStore } from './app/shell-store'
import { useWorkspaceStore } from './app/workspace'
import { densityClass, type Theme } from './prefs'
import type { CommandEntry } from './shared/command'
import ReminderShell from './features/reminders/ReminderShell.vue'
import ClosePromptDialog from './features/settings/ClosePromptDialog.vue'
import { createWindowBehaviorBridge, type CloseChoice } from './features/settings/window-behavior'
import CommandPalette from './shared/components/CommandPalette.vue'
import ConfirmDialog from './shared/components/ConfirmDialog.vue'
import ProjectListDialog from './features/projects/ProjectListDialog.vue'
import TagDialog from './features/tags/TagDialog.vue'
import ProjectListMenu from './features/projects/ProjectListMenu.vue'
import ModuleRail from './shared/components/ModuleRail.vue'
import WindowControls from './shared/components/WindowControls.vue'
import { cn } from './shared/lib/cn'
import { listColor } from './shared/lib/list-color'
import { listIconComponent } from './shared/lib/list-icon'
import { filterTasks, type TaskBoardView } from './task-views'
import {
  matchShortcutAction,
  shortcutUsesModifier,
  type ShortcutActionId
} from './shared/shortcuts'

const route = useRoute()
const router = useRouter()
const shell = useShellStore()
const workspace = useWorkspaceStore()
const prefersDark = useMediaQuery('(prefers-color-scheme: dark)')
const pendingTaskMenu = ref<string | null>(null)
const pendingSettingsPage = ref<string | null>(null)
const collapsedGroups = ref<Record<string, boolean>>({})
const projectDialogOpen = ref(false)
const editingProject = ref<TaskList | null>(null)
const deletingProject = ref<TaskList | null>(null)
const confirmDeleteOpen = ref(false)
const confirmSignOutOpen = ref(false)
const closePromptOpen = ref(false)
const tagDialogOpen = ref(false)
const windowBehavior = createWindowBehaviorBridge()
let stopWindowCloseListener: (() => void) | null = null
let stopTrayQuickAddListener: (() => void) | null = null
const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
const sidebarWidth = ref(readStoredSidebarWidth())

function readStoredSidebarWidth(): number {
  try {
    const stored = localStorage.getItem('planna.sidebarWidth')
    if (stored !== null) {
      const raw = Number(stored)
      if (Number.isFinite(raw)) return Math.min(Math.max(raw, 200), 380)
    }
  } catch {
    // Ignore unavailable storage.
  }
  return 264
}

watch(sidebarWidth, (value) => {
  try {
    localStorage.setItem('planna.sidebarWidth', String(Math.round(value)))
  } catch {
    // Width remains in memory when storage is unavailable.
  }
})

function startSidebarResize(event: PointerEvent): void {
  event.preventDefault()
  const startX = event.clientX
  const startWidth = sidebarWidth.value
  document.body.style.cursor = 'col-resize'
  document.body.style.userSelect = 'none'
  const onMove = (moveEvent: PointerEvent): void => {
    sidebarWidth.value = Math.min(Math.max(200, startWidth + moveEvent.clientX - startX), 380)
  }
  const onUp = (): void => {
    document.body.style.cursor = ''
    document.body.style.userSelect = ''
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
  }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
}

const isAuthRoute = computed(() => route.name === 'auth')
const activeModule = computed(() =>
  isModuleId(String(route.name ?? '')) ? (route.name as ModuleId) : 'tasks'
)
// Modules that own the full main surface and do not show the module sidebar.
const SIDEBARLESS_MODULES: readonly ModuleId[] = ['calendar', 'habits', 'focus', 'notes', 'settings']
const hasSidebar = computed(() => !SIDEBARLESS_MODULES.includes(activeModule.value))
const isDark = computed(
  () => workspace.theme === 'dark' || (workspace.theme === 'auto' && prefersDark.value)
)
const menuGroups = computed(() => groupMenu(staticMenu(activeModule.value)))
const projectNodes = computed<Array<{ list: TaskList; children: TaskList[] }>>(() => {
  const projects = workspace.lists.filter((list) => list.kind !== 'inbox')
  const ids = new Set(projects.map((list) => list.id))
  const byName = (left: TaskList, right: TaskList) => left.name.localeCompare(right.name, 'zh')
  const byOrder = (left: TaskList, right: TaskList) =>
    left.sortOrder - right.sortOrder || byName(left, right)
  const roots = projects
    .filter((list) => !list.parentId || !ids.has(list.parentId))
    .sort(byOrder)
  return roots.map((list) => ({
    list,
    children: projects.filter((child) => child.parentId === list.id).sort(byOrder)
  }))
})
const projectParentOptions = computed(() => projectNodes.value.map((node) => node.list))
const projectDialogParents = computed(() => {
  const editing = editingProject.value
  if (!editing) return projectParentOptions.value
  const hasChildren = projectNodes.value.some(
    (node) => node.list.id === editing.id && node.children.length > 0
  )
  if (hasChildren) return []
  return projectParentOptions.value.filter((list) => list.id !== editing.id)
})
const projectActionError = computed(() => {
  switch (workspace.listError) {
    case 'LIST_NOT_EMPTY':
      return '该项目下还有任务，先移动或删除任务。'
    case 'LIST_HAS_CHILDREN':
      return '该项目下还有子项目，不能移动或删除。'
    case 'LIST_INBOX_PROTECTED':
      return '收集箱是默认清单，不能删除。'
    case 'VERSION_CONFLICT':
      return '项目清单刚被改过，请再试一次。'
    case 'INVALID_LIST_PARENT':
      return '父级项目不可用，请重新选择。'
    case 'LIST_DELETE_FAILED':
      return '删除没有完成，请再试一次。'
    case 'INVALID_LIST':
      return '请检查项目清单的名称和字段。'
    default:
      return ''
  }
})
function taskMenuView(id: string): TaskBoardView | null {
  if (id.startsWith('list:')) return 'list'
  if (
    id === 'inbox' ||
    id === 'today' ||
    id === 'next7' ||
    id === 'all' ||
    id === 'high' ||
    id === 'unscheduled'
  ) {
    return id
  }
  return null
}

const taskCounts = computed<Record<string, number>>(() => {
  if (activeModule.value !== 'tasks') return {}
  const now = new Date()
  const counts: Record<string, number> = {}
  for (const item of taskMenu(workspace.lists)) {
    const view = taskMenuView(item.id)
    if (!view) continue
    counts[item.id] = filterTasks(workspace.taskItems, {
      view,
      listId: item.id.startsWith('list:') ? item.id.slice('list:'.length) : null,
      timeZone,
      now,
      query: '',
      status: 'open'
    }).length
  }
  return counts
})

function unfinishedCount(listId: string): number {
  return taskCounts.value[`list:${listId}`] ?? 0
}

const commandItems = computed<CommandEntry[]>(() => [
  {
    id: 'task:new',
    label: '新建任务',
    hint: '操作',
    group: '操作',
    icon: Plus,
    run: () => {
      void startCreate()
    }
  },
  ...taskMenu(workspace.lists).map((item) => ({
    id: `task:${item.id}`,
    label: item.label,
    hint: '前往',
    group: '任务',
    icon: menuIcon('tasks', item.id),
    run: () => {
      void openTaskMenu(item.id)
    }
  })),
  ...[...PRIMARY_MODULES, SETTINGS_MODULE].map((item) => ({
    id: `module:${item.id}`,
    label: item.label,
    hint: '模块',
    group: '模块',
    icon: MODULE_ICONS[item.id],
    run: () => {
      void router.push(`/${item.id}`)
    }
  })),
  {
    id: 'theme:toggle',
    label: isDark.value ? '切换到浅色主题' : '切换到深色主题',
    hint: '外观',
    group: '外观',
    icon: isDark.value ? Sun : Moon,
    run: () => {
      toggleTheme()
    }
  }
])

watch(
  () => (typeof route.name === 'string' ? route.name : ''),
  (name, previous) => {
    if (!isModuleId(name) || name === previous) return
    if (name === 'tasks' && pendingTaskMenu.value) {
      shell.selectTaskMenu(pendingTaskMenu.value)
      pendingTaskMenu.value = null
      return
    }
    if (name === 'settings' && pendingSettingsPage.value) {
      shell.pageId = pendingSettingsPage.value
      pendingSettingsPage.value = null
      return
    }
    shell.showModule(name)
  },
  { immediate: true }
)

function groupKey(label: string): string {
  return `${activeModule.value}:${label}`
}

function isGroupCollapsed(label: string): boolean {
  return collapsedGroups.value[groupKey(label)] === true
}

function toggleGroup(label: string): void {
  const key = groupKey(label)
  collapsedGroups.value = { ...collapsedGroups.value, [key]: !collapsedGroups.value[key] }
}

function projectColor(list: TaskList): string {
  return list.color ?? listColor(list.id)
}

function nextSortOrder(parentId: string | null): number {
  const siblings = workspace.lists.filter(
    (list) => list.kind !== 'inbox' && list.parentId === parentId
  )
  if (siblings.length === 0) return 0
  return Math.max(...siblings.map((list) => list.sortOrder)) + 1
}

function openProjectDialog(): void {
  workspace.listError = null
  editingProject.value = null
  projectDialogOpen.value = true
}

function openEditProject(list: TaskList): void {
  workspace.listError = null
  editingProject.value = list
  projectDialogOpen.value = true
}

async function createProjectList(input: Omit<CreateProjectListInput, 'id'>): Promise<void> {
  const created = await workspace.addProjectList({
    ...input,
    sortOrder: nextSortOrder(input.parentId ?? null)
  })
  if (!created) return
  projectDialogOpen.value = false
  editingProject.value = null
  if (String(route.name ?? '') !== 'tasks') await router.push('/tasks')
  shell.selectTaskMenu(`list:${created.id}`)
}

async function saveProjectList(input: Omit<CreateProjectListInput, 'id'>): Promise<void> {
  const editing = editingProject.value
  if (!editing) {
    await createProjectList(input)
    return
  }
  const update: UpdateProjectListInput = {
    id: editing.id,
    expectedVersion: editing.version,
    name: input.name,
    description: input.description,
    color: input.color,
    icon: input.icon,
    parentId: input.parentId,
    layout: input.layout,
    sortOrder: editing.sortOrder
  }
  const updated = await workspace.updateProjectList(update)
  if (!updated) return
  projectDialogOpen.value = false
  editingProject.value = null
}

function isFirstProject(list: TaskList): boolean {
  const siblings = workspace.lists
    .filter((candidate) => candidate.kind !== 'inbox' && candidate.parentId === list.parentId)
    .slice()
    .sort(
      (left, right) =>
        left.sortOrder - right.sortOrder || left.name.localeCompare(right.name, 'zh')
    )
  return siblings[0]?.id === list.id
}

async function pinProjectList(list: TaskList): Promise<void> {
  workspace.listError = null
  const siblings = workspace.lists.filter(
    (candidate) => candidate.kind !== 'inbox' && candidate.parentId === list.parentId
  )
  const minimum = siblings.length > 0 ? Math.min(...siblings.map((item) => item.sortOrder)) : 0
  const updated = await workspace.updateProjectList({
    id: list.id,
    expectedVersion: list.version,
    name: list.name,
    description: list.description,
    color: list.color,
    parentId: list.parentId,
    layout: list.layout,
    sortOrder: minimum - 1
  })
  if (!updated) return
}

function confirmDeleteProject(list: TaskList): void {
  workspace.listError = null
  deletingProject.value = list
  confirmDeleteOpen.value = true
}

async function deleteProjectList(): Promise<void> {
  const target = deletingProject.value
  if (!target) return
  const removed = await workspace.deleteProjectList(target.id, target.version)
  confirmDeleteOpen.value = false
  deletingProject.value = null
  if (removed && shell.pageId === `list:${target.id}`) shell.selectTaskMenu('inbox')
}

function selectModule(id: ModuleId): void {
  void router.push(`/${id}`)
}

function onMenu(id: string): void {
  if (activeModule.value === 'tasks') {
    shell.selectTaskMenu(id)
    return
  }
  shell.pageId = id
}

async function openTaskMenu(id: string): Promise<void> {
  pendingTaskMenu.value = id
  await router.push('/tasks')
  await nextTick()
  if (pendingTaskMenu.value === id) {
    shell.selectTaskMenu(id)
    pendingTaskMenu.value = null
  }
}

async function openSync(): Promise<void> {
  if (String(route.name ?? '') === 'settings') {
    shell.pageId = 'sync'
    return
  }
  pendingSettingsPage.value = 'sync'
  await router.push('/settings')
  await nextTick()
  if (pendingSettingsPage.value === 'sync') {
    shell.pageId = 'sync'
    pendingSettingsPage.value = null
  }
}

async function openPersonalize(): Promise<void> {
  if (String(route.name ?? '') === 'settings') {
    shell.pageId = 'appearance'
    return
  }
  pendingSettingsPage.value = 'appearance'
  await router.push('/settings')
  await nextTick()
  if (pendingSettingsPage.value === 'appearance') {
    shell.pageId = 'appearance'
    pendingSettingsPage.value = null
  }
}

async function openShortcutSettings(): Promise<void> {
  if (String(route.name ?? '') === 'settings') {
    shell.pageId = 'shortcuts'
    return
  }
  pendingSettingsPage.value = 'shortcuts'
  await router.push('/settings')
  await nextTick()
  if (pendingSettingsPage.value === 'shortcuts') {
    shell.pageId = 'shortcuts'
    pendingSettingsPage.value = null
  }
}

function setTheme(theme: Theme): void {
  workspace.theme = theme
}

async function signOut(): Promise<void> {
  confirmSignOutOpen.value = false
  await workspace.signOut()
}

function filterByTag(tagId: string): void {
  shell.tagFilter = tagId
  shell.pageId = `tag:${tagId}`
  shell.taskView = 'all'
  shell.taskListId = null
  shell.selectedTaskId = null
}

async function saveTag(input: { name: string; description: string; color: string }): Promise<void> {
  const created = await workspace.addTag(input)
  if (created) tagDialogOpen.value = false
}

async function startCreate(): Promise<void> {
  if (String(route.name ?? '') !== 'tasks') await router.push('/tasks')
  shell.composerOpen = true
}

function openPalette(): void {
  workspace.commandOpen = true
}

function toggleTheme(): void {
  workspace.theme = isDark.value ? 'light' : 'dark'
}

function runCommand(id: string): void {
  commandItems.value.find((item) => item.id === id)?.run()
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    target.isContentEditable
  )
}

async function startNewNote(): Promise<void> {
  if (String(route.name ?? '') !== 'notes') await router.push('/notes')
  await nextTick()
  shell.requestNewNote()
}

function runShortcutAction(actionId: ShortcutActionId): void {
  if (
    workspace.commandOpen &&
    actionId !== 'commandPalette' &&
    actionId !== 'closeOverlay'
  ) {
    return
  }
  switch (actionId) {
    case 'commandPalette':
      workspace.commandOpen = !workspace.commandOpen
      return
    case 'closeOverlay':
      if (workspace.commandOpen) {
        workspace.commandOpen = false
        return
      }
      if (shell.composerOpen) {
        shell.composerOpen = false
        return
      }
      if (shell.selectedTaskId) shell.selectTask(null)
      return
    case 'newTask':
      void startCreate()
      return
    case 'newNote':
      void startNewNote()
      return
    case 'toggleTheme':
      toggleTheme()
      return
    case 'toggleSidebar':
      if (hasSidebar.value) shell.toggleSidebar()
      return
    case 'goTasks':
      void selectModule('tasks')
      return
    case 'goCalendar':
      void selectModule('calendar')
      return
    case 'goHabits':
      void selectModule('habits')
      return
    case 'goFocus':
      void selectModule('focus')
      return
    case 'goNotes':
      void selectModule('notes')
      return
    case 'goSettings':
      void selectModule('settings')
      return
    case 'noteSave':
    case 'noteToggleMode':
      return
  }
}

function onKeydown(event: KeyboardEvent): void {
  if (event.defaultPrevented) return
  const action = matchShortcutAction(event, workspace.shortcuts)
  if (!action) return
  if (action.id === 'noteSave' || action.id === 'noteToggleMode') return
  const binding = workspace.shortcuts[action.id]
  if (
    isTypingTarget(event.target) &&
    !shortcutUsesModifier(binding) &&
    action.id !== 'closeOverlay'
  ) {
    return
  }
  event.preventDefault()
  runShortcutAction(action.id)
}

async function bindDesktopBehavior(): Promise<void> {
  stopWindowCloseListener = await windowBehavior.onCloseRequested(() => {
    closePromptOpen.value = true
  })
  stopTrayQuickAddListener = await windowBehavior.onQuickAdd(() => {
    closePromptOpen.value = false
    void startCreate()
  })
}

function resolveWindowClose(choice: CloseChoice): void {
  closePromptOpen.value = false
  void windowBehavior.resolveClose(choice).catch(() => {
    // The window stays open when the shell is unavailable.
  })
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  void workspace.boot()
  void bindDesktopBehavior()
})

onUnmounted(() => {
  window.removeEventListener('keydown', onKeydown)
  stopWindowCloseListener?.()
  stopWindowCloseListener = null
  stopTrayQuickAddListener?.()
  stopTrayQuickAddListener = null
})
</script>

<template>
  <template v-if="isAuthRoute">
    <router-view />
  </template>
  <template v-else>
    <a
      class="sr-only focus:not-sr-only focus:absolute focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-[var(--panel)] focus:px-3 focus:py-2"
      href="#main-content"
    >
      跳到主内容
    </a>
    <div
      :class="
        cn(
          'flex h-screen overflow-hidden bg-[var(--canvas)] text-[var(--text)]',
          densityClass(workspace.compact)
        )
      "
    >
      <div
        class="relative flex min-h-0 min-w-0 flex-1 overflow-hidden bg-[var(--panel)]"
      >
        <ModuleRail
          :active="activeModule"
          :theme="workspace.theme"
          :signed-in="workspace.status === 'signed_in'"
          :offline="workspace.status === 'offline'"
          :display-name="workspace.user?.nickname || workspace.cachedAccount?.nickname"
          :account-email="workspace.user?.email || workspace.cachedAccount?.email"
          @select="selectModule"
          @search="openPalette"
          @set-theme="setTheme"
          @account="openSync"
          @personalize="openPersonalize"
          @shortcut-settings="openShortcutSettings"
          @sign-out="confirmSignOutOpen = true"
        />

        <aside
          v-if="hasSidebar && !shell.sidebarCollapsed"
          class="relative flex h-full min-h-0 shrink-0 flex-col border-r border-[var(--border)] bg-[var(--list-bg)]"
          :style="{ width: `${sidebarWidth}px` }"
          aria-label="当前模块"
        >


          <div class="min-h-0 flex-1 overflow-y-auto px-0 pt-7 pb-1">
            <template v-if="activeModule === 'tasks'">
              <div class="flex flex-col gap-0.5 px-2.5 pt-1">
                <button
                  v-for="item in TASK_WORKBENCH"
                  :key="item.id"
                  type="button"
                  :class="
                    cn(
                      'group flex h-[var(--row)] w-full items-center gap-2 rounded-lg px-2 text-left text-[length:var(--font-ui)] transition-colors duration-100',
                      shell.pageId === item.id
                        ? 'bg-[var(--fill-strong)] font-medium text-[var(--text)]'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--fill)] hover:text-[var(--text)]'
                    )
                  "
                  :aria-current="shell.pageId === item.id ? 'page' : undefined"
                  @click="onMenu(item.id)"
                >
                  <component
                    :is="menuIcon('tasks', item.id)"
                    :size="16"
                    :class="
                      shell.pageId === item.id
                        ? 'shrink-0 text-[var(--text)]'
                        : 'shrink-0 text-[var(--text-muted)] group-hover:text-[var(--text-secondary)]'
                    "
                    aria-hidden="true"
                  />
                  <span class="min-w-0 flex-1 truncate">{{ item.label }}</span>
                  <span
                    v-if="taskCounts[item.id]"
                    class="shrink-0 text-[10.5px] tabular-nums text-[var(--text-muted)]"
                  >
                    {{ taskCounts[item.id] }}
                  </span>
                </button>
              </div>

              <section class="mt-1 border-t border-[var(--border)]">
                <div class="flex items-center gap-1 px-3 pt-2.5 pb-1.5">
                  <button
                    type="button"
                    class="flex min-w-0 flex-1 items-center gap-1.5 text-[11px] font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text)]"
                    :aria-expanded="!isGroupCollapsed('项目清单')"
                    @click="toggleGroup('项目清单')"
                  >
                    <ChevronRight
                      :size="12"
                      :class="
                        cn(
                          'shrink-0 transition-transform duration-150',
                          !isGroupCollapsed('项目清单') && 'rotate-90'
                        )
                      "
                      aria-hidden="true"
                    />
                    <span class="min-w-0 truncate text-left">项目清单</span>
                  </button>
                  <button
                    type="button"
                    class="grid size-6 shrink-0 place-items-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
                    aria-label="新建项目清单"
                    title="新建项目清单"
                    @click="openProjectDialog"
                  >
                    <Plus :size="14" aria-hidden="true" />
                  </button>
                </div>
                <p
                  v-if="!projectDialogOpen && projectActionError"
                  class="mx-2.5 mb-2 rounded-md bg-[var(--danger-soft)] px-2 py-1.5 text-[11px] leading-4 text-[var(--danger)]"
                  role="alert"
                >
                  {{ projectActionError }}
                </p>
                <div
                  v-show="!isGroupCollapsed('项目清单')"
                  class="flex flex-col gap-0.5 px-2.5 pb-2"
                >
                  <template v-for="node in projectNodes" :key="node.list.id">
                    <div
                      :class="
                        cn(
                          'group/project flex h-[var(--row)] w-full items-center gap-1 rounded-lg pr-1 transition-colors duration-100',
                          shell.pageId === `list:${node.list.id}`
                            ? 'bg-[var(--fill-strong)] text-[var(--text)]'
                            : 'text-[var(--text-secondary)] hover:bg-[var(--fill)] hover:text-[var(--text)]'
                        )
                      "
                    >
                      <button
                        type="button"
                        class="flex min-w-0 flex-1 items-center gap-2 px-2 text-left text-[length:var(--font-ui)]"
                        :aria-current="shell.pageId === `list:${node.list.id}` ? 'page' : undefined"
                        @click="onMenu(`list:${node.list.id}`)"
                      >
                        <span
                          class="grid size-[18px] shrink-0 place-items-center rounded-[5px] text-white"
                          :style="{ backgroundColor: projectColor(node.list) }"
                          aria-hidden="true"
                        >
                          <component
                            :is="listIconComponent(node.list.icon)"
                            :size="11"
                            :stroke-width="2.5"
                          />
                        </span>
                        <span
                          class="min-w-0 flex-1 truncate"
                          :class="shell.pageId === `list:${node.list.id}` && 'font-medium'"
                        >
                          {{ node.list.name }}
                        </span>
                      </button>
                      <div
                        class="relative grid size-6 shrink-0 place-items-center"
                        :title="unfinishedCount(node.list.id) > 0 ? `${unfinishedCount(node.list.id)} 个未完成任务` : undefined"
                      >
                        <span
                          v-if="unfinishedCount(node.list.id) > 0"
                          class="text-[10.5px] tabular-nums text-[var(--text-muted)] transition-opacity group-hover/project:opacity-0 group-focus-within/project:opacity-0 group-has-[[data-state=open]]/project:opacity-0 [@media(hover:none)]:opacity-0"
                          aria-hidden="true"
                        >
                          {{ unfinishedCount(node.list.id) }}
                        </span>
                        <span v-if="unfinishedCount(node.list.id) > 0" class="sr-only">
                          {{ unfinishedCount(node.list.id) }} 个未完成任务
                        </span>
                        <div
                          class="absolute inset-0 opacity-0 transition-opacity group-hover/project:opacity-100 group-focus-within/project:opacity-100 has-[[data-state=open]]:opacity-100 [@media(hover:none)]:opacity-100"
                        >
                          <ProjectListMenu
                            :list="node.list"
                            :first="isFirstProject(node.list)"
                            @edit="openEditProject(node.list)"
                            @pin="pinProjectList(node.list)"
                            @delete="confirmDeleteProject(node.list)"
                          />
                        </div>
                      </div>
                    </div>
                    <div
                      v-for="child in node.children"
                      :key="child.id"
                      :class="
                        cn(
                          'group/project flex h-[var(--row)] w-full items-center gap-1 rounded-lg pr-1 transition-colors duration-100',
                          shell.pageId === `list:${child.id}`
                            ? 'bg-[var(--fill-strong)] text-[var(--text)]'
                            : 'text-[var(--text-secondary)] hover:bg-[var(--fill)] hover:text-[var(--text)]'
                        )
                      "
                    >
                      <button
                        type="button"
                        class="flex min-w-0 flex-1 items-center gap-2 py-0 pr-2 pl-8 text-left text-[length:var(--font-ui)]"
                        :aria-current="shell.pageId === `list:${child.id}` ? 'page' : undefined"
                        @click="onMenu(`list:${child.id}`)"
                      >
                        <span
                          class="grid size-[16px] shrink-0 place-items-center rounded-[4px] text-white"
                          :style="{ backgroundColor: projectColor(child) }"
                          aria-hidden="true"
                        >
                          <component
                            :is="listIconComponent(child.icon)"
                            :size="9"
                            :stroke-width="2.5"
                          />
                        </span>
                        <span
                          class="min-w-0 flex-1 truncate"
                          :class="shell.pageId === `list:${child.id}` && 'font-medium'"
                        >
                          {{ child.name }}
                        </span>
                      </button>
                      <div
                        class="relative grid size-6 shrink-0 place-items-center"
                        :title="unfinishedCount(child.id) > 0 ? `${unfinishedCount(child.id)} 个未完成任务` : undefined"
                      >
                        <span
                          v-if="unfinishedCount(child.id) > 0"
                          class="text-[10.5px] tabular-nums text-[var(--text-muted)] transition-opacity group-hover/project:opacity-0 group-focus-within/project:opacity-0 group-has-[[data-state=open]]/project:opacity-0 [@media(hover:none)]:opacity-0"
                          aria-hidden="true"
                        >
                          {{ unfinishedCount(child.id) }}
                        </span>
                        <span v-if="unfinishedCount(child.id) > 0" class="sr-only">
                          {{ unfinishedCount(child.id) }} 个未完成任务
                        </span>
                        <div
                          class="absolute inset-0 opacity-0 transition-opacity group-hover/project:opacity-100 group-focus-within/project:opacity-100 has-[[data-state=open]]:opacity-100 [@media(hover:none)]:opacity-100"
                        >
                          <ProjectListMenu
                            :list="child"
                            :first="isFirstProject(child)"
                            @edit="openEditProject(child)"
                            @pin="pinProjectList(child)"
                            @delete="confirmDeleteProject(child)"
                          />
                        </div>
                      </div>
                    </div>
                  </template>
                  <p
                    v-if="projectNodes.length === 0"
                    class="m-0 px-2 py-2 text-[11px] leading-5 text-[var(--text-muted)]"
                  >
                    还没有项目清单，点击右上角 + 新建。
                  </p>
                </div>
              </section>

              <section class="border-t border-[var(--border)]">
                <div class="flex items-center px-3 pt-2.5 pb-1.5">
                  <span class="min-w-0 flex-1 text-[11px] font-medium text-[var(--text-muted)]">标签</span>
                  <button
                    type="button"
                    class="grid size-6 place-items-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
                    aria-label="新建标签"
                    title="新建标签"
                    @click="tagDialogOpen = true"
                  >
                    <Plus :size="14" aria-hidden="true" />
                  </button>
                </div>
                <div v-if="workspace.tags.length > 0" class="flex flex-col gap-0.5 px-2.5 pb-2">
                  <button
                    v-for="tag in workspace.tags"
                    :key="tag.id"
                    type="button"
                    :class="
                      cn(
                        'group flex h-[var(--row)] w-full items-center gap-2 rounded-lg px-2 text-left text-[length:var(--font-ui)] transition-colors duration-100',
                        shell.tagFilter === tag.id
                          ? 'bg-[var(--fill-strong)] font-medium text-[var(--text)]'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--fill)] hover:text-[var(--text)]'
                      )
                    "
                    :aria-current="shell.tagFilter === tag.id ? 'page' : undefined"
                    @click="filterByTag(tag.id)"
                  >
                    <span
                      class="size-2.5 shrink-0 rounded-full"
                      :style="{ backgroundColor: tag.color }"
                      aria-hidden="true"
                    />
                    <span class="min-w-0 flex-1 truncate">{{ tag.name }}</span>
                  </button>
                </div>
                <p v-else class="m-0 px-2.5 pb-2 text-[11px] leading-5 text-[var(--text-muted)]">
                  还没有标签，点击 + 新建。
                </p>
              </section>
            </template>

            <template v-else>
              <section
                v-for="(group, index) in menuGroups"
                :key="group.label"
                :class="index > 0 && 'border-t border-[var(--border)]'"
              >
                <button
                  type="button"
                  class="flex w-full items-center gap-1.5 px-3 pt-2.5 pb-1.5 text-[11px] font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text)]"
                  :aria-expanded="!isGroupCollapsed(group.label)"
                  @click="toggleGroup(group.label)"
                >
                  <ChevronRight
                    :size="12"
                    :class="
                      cn(
                        'shrink-0 transition-transform duration-150',
                        !isGroupCollapsed(group.label) && 'rotate-90'
                      )
                    "
                    aria-hidden="true"
                  />
                  <span class="min-w-0 flex-1 truncate text-left">{{ group.label }}</span>
                </button>
                <div
                  v-show="!isGroupCollapsed(group.label)"
                  class="flex flex-col gap-0.5 px-2.5 pb-2"
                >
                  <button
                    v-for="item in group.items"
                    :key="item.id"
                    type="button"
                    :class="
                      cn(
                        'group flex h-[var(--row)] w-full items-center gap-2 rounded-lg px-2 text-left text-[length:var(--font-ui)] transition-colors duration-100',
                        shell.pageId === item.id
                          ? 'bg-[var(--fill-strong)] font-medium text-[var(--text)]'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--fill)] hover:text-[var(--text)]'
                      )
                    "
                    :aria-current="shell.pageId === item.id ? 'page' : undefined"
                    @click="onMenu(item.id)"
                  >
                    <component
                      :is="menuIcon(activeModule, item.id)"
                      :size="16"
                      :class="
                        shell.pageId === item.id
                          ? 'shrink-0 text-[var(--text)]'
                          : 'shrink-0 text-[var(--text-muted)] group-hover:text-[var(--text-secondary)]'
                      "
                      aria-hidden="true"
                    />
                    <span class="min-w-0 flex-1 truncate">{{ item.label }}</span>
                    <span
                      v-if="taskCounts[item.id]"
                      class="shrink-0 text-[10.5px] tabular-nums text-[var(--text-muted)]"
                    >
                      {{ taskCounts[item.id] }}
                    </span>
                  </button>
                </div>
              </section>
            </template>
          </div>

        </aside>

        <div
          v-if="hasSidebar"
          class="group relative w-1 shrink-0 cursor-col-resize"
          role="separator"
          aria-orientation="vertical"
          aria-label="调整侧栏宽度"
          @pointerdown="startSidebarResize"
        >
          <span
            class="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-transparent transition-colors group-hover:bg-[var(--accent)]"
            aria-hidden="true"
          />
        </div>

        <CommandPalette
          :open="workspace.commandOpen"
          :items="commandItems"
          @close="workspace.commandOpen = false"
          @select="runCommand"
        />

        <TagDialog
          :open="tagDialogOpen"
          :busy="workspace.tagLoading"
          :error="workspace.tagError"
          @close="tagDialogOpen = false"
          @save="saveTag"
        />
        <ProjectListDialog
          :open="projectDialogOpen"
          :list="editingProject"
          :parents="projectDialogParents"
          :busy="workspace.listLoading"
          :error="workspace.listError"
          @close="projectDialogOpen = false; editingProject = null"
          @save="saveProjectList"
        />
        <ConfirmDialog
          :open="confirmDeleteOpen"
          :title="`删除「${deletingProject?.name ?? '项目清单'}」`"
          message="删除后无法恢复；项目下仍有任务或子项目时不能删除。"
          confirm-label="删除"
          @confirm="deleteProjectList"
          @cancel="confirmDeleteOpen = false; deletingProject = null"
        />
        <ConfirmDialog
          :open="confirmSignOutOpen"
          title="退出登录"
          message="这台电脑上的任务会保留。下次登录后可以继续同步。"
          confirm-label="退出"
          @confirm="signOut"
          @cancel="confirmSignOutOpen = false"
        />
        <main
          id="main-content"
          :class="
            cn(
              'flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[var(--panel)] pt-8'
            )
          "
        >
          <router-view />
        </main>

        <div
          class="fixed top-0 right-0 left-[var(--rail)] z-40 flex h-8 items-stretch"
          data-tauri-drag-region="deep"
        >
          <WindowControls />
        </div>
      </div>
    </div>
  </template>
      <ClosePromptDialog
        :open="closePromptOpen"
        @hide="resolveWindowClose('hide')"
        @quit="resolveWindowClose('quit')"
        @cancel="resolveWindowClose('cancel')"
      />

  <ReminderShell />
</template>
