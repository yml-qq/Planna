import { acceptHMRUpdate, defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import {
  createBridge,
  type CreateProjectListInput,
  type NewTagInput,
  type Note,
  type Step,
  type StepUpdate,
  type Task,
  type TaskList,
  type TaskUpdate,
  type UpdateProjectListInput
} from '../api'
import { normalizeTheme, type Theme } from '../prefs'
import {
  normalizePalette,
  THEME_PALETTES,
  type PaletteId
} from '../shared/design/palettes'
import { createHabitStore, type HabitDraft } from '../habits'
import type { HabitPatch, HabitLogJournalInput } from '../api'
import { createNoteStore } from '../notes'
import {
  createSessionStore,
  type ChangeEmailInput,
  type ChangePasswordInput,
  type RegisterInput,
  type ResetPasswordInput
} from '../session'
import { createTaskStore, type AddTaskOptions } from '../tasks'
import {
  normalizeShortcuts,
  SHORTCUT_ACTIONS,
  type ShortcutActionId,
  type ShortcutBindings
} from '../shared/shortcuts'
import { normalizeAvatar, type UserAvatar } from '../shared/avatar'

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function writeStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Preferences stay in memory when storage is unavailable.
  }
}

function readBaseUrl(): string {
  return readStorage('planna.baseUrl') ?? 'http://127.0.0.1:5080'
}

function readShortcuts(): ShortcutBindings {
  const raw = readStorage('planna.shortcuts')
  if (!raw) return normalizeShortcuts(null)
  try {
    return normalizeShortcuts(JSON.parse(raw))
  } catch {
    return normalizeShortcuts(null)
  }
}

function readAvatar(): UserAvatar {
  const raw = readStorage('planna.avatar')
  if (!raw) return normalizeAvatar(null)
  try {
    return normalizeAvatar(JSON.parse(raw))
  } catch {
    return normalizeAvatar(null)
  }
}

function readDeviceId(): string {
  const existing = readStorage('planna.deviceId')
  if (existing) return existing
  const generated = crypto.randomUUID()
  writeStorage('planna.deviceId', generated)
  return generated
}

function paintTheme(theme: Theme): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  if (theme === 'auto') root.dataset.theme = 'auto'
  else root.dataset.theme = theme
}

const PALETTE_PROPERTIES = [
  '--canvas',
  '--panel',
  '--panel-raised',
  '--list-bg',
  '--rail-bg',
  '--rail-fg',
  '--solid',
  '--solid-fg',
  '--text',
  '--text-secondary',
  '--text-muted',
  '--text-soft',
  '--accent',
  '--accent-hover',
  '--accent-fg',
  '--accent-soft',
  '--accent-glow',
  '--selection',
  '--danger',
  '--danger-soft',
  '--border',
  '--border-strong',
  '--fill',
  '--fill-strong',
  '--scrollbar'
] as const

/** Maps the official shadcn-vue base color tokens onto the app's design variables. */
function paintPalette(palette: PaletteId, dark: boolean): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  for (const property of PALETTE_PROPERTIES) root.style.removeProperty(property)
  const definition = THEME_PALETTES.find((entry) => entry.id === palette)
  if (!definition) return
  if (definition.legacy) {
    // Original look: the stylesheet's light/dark tokens supply every surface.
    // The rail still uses the app-rail class, so give it neutral rail tokens.
    root.style.setProperty('--rail-bg', dark ? '#0e0e10' : '#f6f6f7')
    root.style.setProperty('--rail-fg', dark ? '#f4f4f5' : '#18181b')
    return
  }
  const tokens = dark ? definition.dark : definition.light
  const set = (property: string, value: string) => root.style.setProperty(property, value)
  const hoverMix = dark ? 'white' : 'black'
  set('--canvas', tokens.background)
  set(
    '--panel',
    dark ? tokens.background : `color-mix(in srgb, ${tokens.background} 55%, white)`
  )
  set('--panel-raised', tokens.card)
  set('--list-bg', tokens.muted)
  // Solid accent rail, darkened so it does not glare next to the tinted panels.
  set(
    '--rail-bg',
    `color-mix(in srgb, ${tokens.primary} ${dark ? 35 : 72}%, black)`
  )
  set('--rail-fg', '#ffffff')
  set('--solid', tokens.primary)
  set('--solid-fg', tokens.primaryForeground)
  set('--text', tokens.foreground)
  set(
    '--text-secondary',
    `color-mix(in srgb, ${tokens.foreground} 78%, ${tokens.background})`
  )
  set('--text-muted', tokens.mutedForeground)
  set(
    '--text-soft',
    `color-mix(in srgb, ${tokens.mutedForeground} 70%, ${tokens.background})`
  )
  set('--accent', tokens.primary)
  set('--accent-hover', `color-mix(in srgb, ${tokens.primary} 88%, ${hoverMix})`)
  set('--accent-fg', tokens.primaryForeground)
  set('--accent-soft', tokens.accent)
  set('--accent-glow', `color-mix(in srgb, ${tokens.ring} 24%, transparent)`)
  set('--selection', tokens.sidebarAccent)
  set('--danger', tokens.destructive)
  set('--danger-soft', `color-mix(in srgb, ${tokens.destructive} 12%, transparent)`)
  set('--border', tokens.border)
  set('--border-strong', tokens.input)
  set('--fill', `color-mix(in srgb, ${tokens.sidebarAccent} 60%, transparent)`)
  set(
    '--fill-strong',
    dark
      ? tokens.sidebarAccent
      : `color-mix(in srgb, ${tokens.sidebarAccent} 55%, ${tokens.primary})`
  )
  set('--scrollbar', `color-mix(in srgb, ${tokens.mutedForeground} 40%, transparent)`)
}

export const useWorkspaceStore = defineStore('workspace', () => {
  const bridge = createBridge()
  const baseUrl = ref(readBaseUrl())
  const deviceId = readDeviceId()
  const session = createSessionStore(bridge, {
    baseUrl: () => baseUrl.value,
    deviceId
  })
  const tasks = createTaskStore(bridge)
  const habits = createHabitStore(bridge, {
    timeZone: () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  })
  const notes = createNoteStore(bridge, {
    baseUrl: () => baseUrl.value
  })
  const theme = ref<Theme>(normalizeTheme(readStorage('planna.theme')))
  const palette = ref<PaletteId>(normalizePalette(readStorage('planna.palette')))
  const compact = ref(readStorage('planna.density') === 'compact')
  const shortcuts = ref<ShortcutBindings>(readShortcuts())
  const avatar = ref<UserAvatar>(readAvatar())
  const commandOpen = ref(false)
  const booted = ref(false)
  const media =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null
  const systemDark = ref(media?.matches ?? false)
  media?.addEventListener('change', (event) => {
    systemDark.value = event.matches
  })
  const isDarkMode = computed(
    () => theme.value === 'dark' || (theme.value === 'auto' && systemDark.value)
  )

  function paintAll(): void {
    paintTheme(theme.value)
    paintPalette(palette.value, isDarkMode.value)
  }

  paintAll()

  watch(theme, (value) => {
    writeStorage('planna.theme', value)
  })
  watch(palette, (value) => {
    writeStorage('planna.palette', value)
  })
  watch([theme, palette, isDarkMode], () => {
    paintAll()
  })
  watch(compact, (value) => {
    writeStorage('planna.density', value ? 'compact' : 'regular')
  })
  watch(
    shortcuts,
    (value) => {
      writeStorage('planna.shortcuts', JSON.stringify(value))
    },
    { deep: true }
  )
  watch(
    avatar,
    (value) => {
      writeStorage('planna.avatar', JSON.stringify(value))
    },
    { deep: true }
  )
  watch(baseUrl, (value) => {
    writeStorage('planna.baseUrl', value)
  })

  function setShortcut(actionId: ShortcutActionId, binding: string): void {
    shortcuts.value = { ...shortcuts.value, [actionId]: binding }
  }

  function resetShortcut(actionId: ShortcutActionId): void {
    const definition = SHORTCUT_ACTIONS.find((action) => action.id === actionId)
    if (definition) setShortcut(actionId, definition.defaultBinding)
  }

  function resetAllShortcuts(): void {
    shortcuts.value = normalizeShortcuts(null)
  }

  function setAvatar(value: UserAvatar): void {
    avatar.value = normalizeAvatar(value)
  }

  async function boot(): Promise<void> {
    try {
      await Promise.all([session.restore(), tasks.refresh(), habits.refresh(), notes.refreshAll()])
    } finally {
      booted.value = true
    }
  }

  return {
    baseUrl,
    theme,
    palette,
    compact,
    shortcuts,
    setShortcut,
    resetShortcut,
    resetAllShortcuts,
    avatar,
    setAvatar,
    commandOpen,
    booted,
    taskItems: tasks.tasks,
    lists: tasks.lists,
    taskLoading: tasks.loading,
    taskError: tasks.error,
    listLoading: tasks.listLoading,
    listError: tasks.listError,
    steps: tasks.steps,
    stepLoading: tasks.stepLoading,
    stepError: tasks.stepError,
    tags: tasks.tags,
    tagLoading: tasks.tagLoading,
    tagError: tasks.tagError,
    taskTagMap: tasks.taskTagMap,
    habitItems: habits.habits,
    habitLogs: habits.logs,
    habitTodayLogs: habits.todayLogs,
    habitStreaks: habits.streaks,
    habitLoading: habits.loading,
    habitSaving: habits.saving,
    habitError: habits.error,
    refreshHabits: habits.refresh,
    addHabit: (draft: HabitDraft) => habits.create(draft),
    editHabit: (habitId: string, draft: HabitDraft) => habits.updateHabit(habitId, draft),
    patchHabit: (habitId: string, patch: HabitPatch) => habits.updatePatch(habitId, patch),
    pauseHabit: (habitId: string) => habits.togglePause(habitId),
    checkInHabit: (habitId: string, date?: string) => habits.checkIn(habitId, date),
    completeHabitToday: (habitId: string) => habits.completeToday(habitId),
    saveHabitJournal: (input: HabitLogJournalInput) =>
      habits.saveJournal(input.habitId, input.logDate, input.note, input.mood),
    removeHabit: (habitId: string) => habits.remove(habitId),
    notes: notes.notes,
    noteFolders: notes.folders,
    trashNotes: notes.trash,
    noteLoading: notes.loading,
    noteError: notes.error,
    refreshNotes: () => notes.refreshAll(),
    refreshNoteFolders: () => notes.refreshFolders(),
    refreshNoteTrash: () => notes.refreshTrash(),
    addNote: (
      title: string,
      content: string,
      taskId?: string | null,
      folderId?: string | null
    ) => notes.create(title, content, taskId ?? null, folderId ?? null),
    editNote: (
      noteId: string,
      expectedVersion: number,
      patch: { title?: string; content?: string }
    ) => notes.update(noteId, expectedVersion, patch),
    deleteNote: (note: Note) => notes.remove(note),
    restoreNote: (noteId: string) => notes.restore(noteId),
    purgeNote: (noteId: string) => notes.purge(noteId),
    emptyNoteTrash: () => notes.emptyTrash(),
    createNoteFolder: (name: string, parentId: string | null) => notes.createFolder(name, parentId),
    renameNoteFolder: (id: string, name: string) => notes.renameFolder(id, name),
    deleteNoteFolder: (id: string) => notes.deleteFolder(id),
    moveNoteToFolder: (noteId: string, folderId: string | null) => notes.moveNote(noteId, folderId),
    status: session.status,
    user: session.user,
    cachedAccount: session.cachedAccount,
    busy: session.busy,
    accountError: session.error,
    accountRetryAfter: session.retryAfter,
    codeSent: session.requested,
    lastSync: session.lastSync,
    restore: session.restore,
    devices: session.devices,
    devicesLoading: session.devicesLoading,
    devicesError: session.devicesError,
    refreshDevices: session.refreshDevices,
    revokeDevice: session.revokeDevice,
    revokeOtherDevices: session.revokeOtherDevices,
    boot,
    refreshTasks: tasks.refresh,
    addTask: (title: string, options?: string | AddTaskOptions): Promise<Task | null> =>
      tasks.add(title, options),
    addProjectList: (input: Omit<CreateProjectListInput, 'id'>): Promise<TaskList | null> =>
      tasks.addList(input),
    updateProjectList: (input: UpdateProjectListInput): Promise<TaskList | null> =>
      tasks.updateList(input),
    deleteProjectList: (id: string, expectedVersion: number): Promise<boolean> =>
      tasks.deleteList(id, expectedVersion),
    setTaskStatus: (task: Task, status: Task['status']): Promise<boolean> => tasks.setStatus(task, status),
    saveTask: (task: Task, patch: TaskUpdate): Promise<boolean> => tasks.save(task, patch),
    deleteTask: (task: Task): Promise<boolean> => tasks.deleteTask(task),
    rescheduleTasks: (taskIds: readonly string[], dueLocalDate: string) =>
      tasks.reschedule(taskIds, dueLocalDate),
    loadSteps: (taskId: string): Promise<void> => tasks.loadSteps(taskId),
    clearSteps: (): void => tasks.clearSteps(),
    addStep: (taskId: string, title: string) => tasks.addStep(taskId, title),
    toggleStep: (step: Step) => tasks.toggleStep(step),
    updateStep: (step: Step, patch: StepUpdate) => tasks.updateStep(step, patch),
    deleteStep: (step: Step) => tasks.deleteStep(step),
    addTag: (input: Omit<NewTagInput, 'id'>) => tasks.addTag(input),
    setTaskTags: (taskId: string, tagIds: string[]) => tasks.setTaskTags(taskId, tagIds),
    tagsForTask: (taskId: string) => tasks.tagsForTask(taskId),
    requestCode: (email: string): Promise<boolean> => session.requestCode(email),
    signIn: (email: string, code: string): Promise<boolean> => session.signIn(email, code),
    requestRegisterCode: (email: string): Promise<boolean> => session.requestRegisterCode(email),
    registerAccount: (input: RegisterInput) => session.register(input),
    requestPasswordResetCode: (email: string): Promise<boolean> =>
      session.requestPasswordResetCode(email),
    resetPassword: (input: ResetPasswordInput) => session.resetPassword(input),
    changePassword: (input: ChangePasswordInput) => session.changePassword(input),
    requestEmailChangeCode: (newEmail: string, currentPassword: string): Promise<boolean> =>
      session.requestEmailChangeCode(newEmail, currentPassword),
    changeEmail: (input: ChangeEmailInput) => session.changeEmail(input),
    signInWithPassword: (email: string, password: string): Promise<boolean> =>
      session.signInWithPassword(email, password),
    signOut: (): Promise<void> => session.signOut(),
    sync: (): Promise<boolean> => session.sync()
  }
})

if (import.meta.hot) {
  import.meta.hot.accept(acceptHMRUpdate(useWorkspaceStore, import.meta.hot))
}
