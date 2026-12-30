import { defineStore } from 'pinia'
import { ref, watch } from 'vue'
import type { ModuleId } from './navigation'
import { defaultPage } from './navigation'
import type { StatusFilter, TaskBoardView } from '../task-views'

const SIDEBAR_COLLAPSED_KEY = 'planna.sidebarCollapsed'

function readSidebarCollapsed(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === 'true'
  } catch {
    return false
  }
}

export const useShellStore = defineStore('shell', () => {
  const pageId = ref('today')
  const sidebarCollapsed = ref(readSidebarCollapsed())

  watch(sidebarCollapsed, (value) => {
    try {
      localStorage.setItem(SIDEBAR_COLLAPSED_KEY, value ? 'true' : 'false')
    } catch {
      // Collapse state remains in memory when storage is unavailable.
    }
  })

  function toggleSidebar(): void {
    sidebarCollapsed.value = !sidebarCollapsed.value
  }
  const taskListId = ref<string | null>(null)
  const taskView = ref<TaskBoardView>('today')
  const query = ref('')
  const status = ref<StatusFilter>('all')
  const selectedTaskId = ref<string | null>(null)
  const composerOpen = ref(false)
  const hideDoneToday = ref(false)
  const tagFilter = ref<string | null>(null)
  const newNoteRequest = ref(0)

  function requestNewNote(): void {
    newNoteRequest.value += 1
  }

  function showModule(module: ModuleId): void {
    tagFilter.value = null
    pageId.value = defaultPage(module)
    if (module !== 'tasks') selectedTaskId.value = null
    if (module === 'tasks') {
      taskView.value = 'today'
      taskListId.value = null
    }
  }

  function selectTaskMenu(id: string): void {
    tagFilter.value = null
    pageId.value = id
    if (id.startsWith('list:')) {
      taskView.value = 'list'
      taskListId.value = id.slice('list:'.length)
      return
    }
    taskListId.value = null
    if (id === 'inbox' || id === 'today' || id === 'next7' || id === 'all' || id === 'high' || id === 'unscheduled') {
      taskView.value = id
    }
  }

  function selectTask(id: string | null): void {
    selectedTaskId.value = id
  }

  return {
    pageId,
    sidebarCollapsed,
    toggleSidebar,
    taskListId,
    taskView,
    query,
    status,
    selectedTaskId,
    composerOpen,
    hideDoneToday,
    tagFilter,
    newNoteRequest,
    requestNewNote,
    showModule,
    selectTaskMenu,
    selectTask
  }
})
