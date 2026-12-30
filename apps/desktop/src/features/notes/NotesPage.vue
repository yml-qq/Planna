<script setup lang="ts">
import {
  Check,
  ChevronRight,
  Ellipsis,
  FileText,
  FolderOpen,
  FolderPlus,
  NotebookPen,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Redo2,
  RotateCcw,
  SquarePen,
  Star,
  Trash2,
  Undo2,
  X
} from '@lucide/vue'
import {
  computed,
  defineAsyncComponent,
  defineComponent,
  h,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
  type ComponentPublicInstance
} from 'vue'
import { useShellStore } from '../../app/shell-store'
import { useWorkspaceStore } from '../../app/workspace'
import type { Note, NoteFolder } from '../../api'
import { markdownWordCount } from '../../markdown'
import { folderPath } from '../../notes'
import ConfirmDialog from '../../shared/components/ConfirmDialog.vue'
import { cn } from '../../shared/lib/cn'

const EditorLoading = defineComponent({
  name: 'EditorLoading',
  setup() {
    return () =>
      h(
        'div',
        {
          class:
            'flex min-h-[160px] items-center justify-center text-[12px] text-[var(--text-muted)]'
        },
        '正在加载编辑器…'
      )
  }
})

// Milkdown and its editor modules are fetched only after a note is opened.
const MarkdownEditor = defineAsyncComponent({
  loader: () => import('./MarkdownEditor.vue'),
  loadingComponent: EditorLoading,
  delay: 0
})

type MenuState =
  | { kind: 'note'; noteId: string; x: number; y: number }
  | { kind: 'folder'; folderId: string; x: number; y: number }

type SmartView = 'all' | 'recent' | 'favorites' | 'trash'

const SMART_VIEWS: ReadonlyArray<{ id: SmartView; label: string }> = [
  { id: 'all', label: '全部笔记' },
  { id: 'recent', label: '最近编辑' },
  { id: 'favorites', label: '收藏笔记' },
  { id: 'trash', label: '回收站' }
]

interface TreeRow {
  key: string
  kind: 'folder' | 'note' | 'label'
  depth: number
  folder?: NoteFolder
  note?: Note
  label?: string
}

interface FolderDraft {
  mode: 'create' | 'rename'
  id?: string
  parentId: string | null
  name: string
}

const workspace = useWorkspaceStore()
const shell = useShellStore()
const COLLAPSE_KEY = 'planna.noteFolderCollapsed'
const FAVORITES_KEY = 'planna.noteFavorites'
const NOTE_SIDEBAR_COLLAPSED_KEY = 'planna.noteSidebarCollapsed'
const AUTO_SAVE_DELAY_MS = 650

function readNoteSidebarCollapsed(): boolean {
  try {
    return localStorage.getItem(NOTE_SIDEBAR_COLLAPSED_KEY) === 'true'
  } catch {
    return false
  }
}

const selectedNoteId = ref<string | null>(null)
const selectedFolderId = ref<string | null>(null)
const noteSidebarCollapsed = ref(readNoteSidebarCollapsed())
const activeSmartView = ref<SmartView>('all')
const plusMenuOpen = ref(false)
const collapsedFolders = ref<Record<string, boolean>>(readCollapsedFolders())
const favorites = ref<Record<string, boolean>>(readFavorites())
const folderDraft = ref<FolderDraft | null>(null)
const folderInput = ref<HTMLInputElement | null>(null)
const menu = ref<MenuState | null>(null)
const movingNote = ref<Note | null>(null)
const moveDialog = ref<HTMLDialogElement | null>(null)
const deletingNote = ref<Note | null>(null)
const deletingFolder = ref<NoteFolder | null>(null)
const permanentlyDeletingNote = ref<Note | null>(null)
const emptyingTrash = ref(false)
const draftTitle = ref('')
const draftContent = ref('')
const dirty = ref(false)
const saveState = ref<'saved' | 'saving' | 'error' | 'unsaved'>('saved')
const saveError = ref<string | null>(null)
const canUndo = ref(false)
const canRedo = ref(false)
const editorMode = ref<'wysiwyg' | 'source'>('wysiwyg')
const editorRef = ref<{
  flush: () => string
  focus: () => void
  undo: () => void
  redo: () => void
  toggleMode: () => Promise<void>
} | null>(null)
const titleInput = ref<HTMLInputElement | null>(null)

let saveTimer: ReturnType<typeof setTimeout> | null = null
let inFlight: Promise<boolean> | null = null

function readFavorites(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(FAVORITES_KEY)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const result: Record<string, boolean> = {}
    for (const [key, value] of Object.entries(parsed)) {
      if (value === true) result[key] = true
    }
    return result
  } catch {
    return {}
  }
}

watch(
  favorites,
  (value) => {
    try {
      localStorage.setItem(FAVORITES_KEY, JSON.stringify(value))
    } catch {
      // Favorite state still applies in memory.
    }
  },
  { deep: true }
)

watch(noteSidebarCollapsed, (value) => {
  try {
    localStorage.setItem(NOTE_SIDEBAR_COLLAPSED_KEY, value ? 'true' : 'false')
  } catch {
    // Collapse state still applies in memory.
  }
})

watch(
  selectedNoteId,
  (noteId) => {
    // The collapse toggle lives in the breadcrumb bar; keep the sidebar reachable without one.
    if (!noteId && noteSidebarCollapsed.value) noteSidebarCollapsed.value = false
  },
  { immediate: true }
)

function toggleNoteSidebar(): void {
  noteSidebarCollapsed.value = !noteSidebarCollapsed.value
}

function readCollapsedFolders(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(COLLAPSE_KEY)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const result: Record<string, boolean> = {}
    for (const [key, value] of Object.entries(parsed)) {
      if (value === true) result[key] = true
    }
    return result
  } catch {
    return {}
  }
}

watch(
  collapsedFolders,
  (value) => {
    try {
      localStorage.setItem(COLLAPSE_KEY, JSON.stringify(value))
    } catch {
      // Collapse state still applies in memory.
    }
  },
  { deep: true }
)

/* ------------------------------------------------------------------ */
/* Derived directory data                                              */
/* ------------------------------------------------------------------ */

function displayTitle(note: Note): string {
  return note.title.trim() || '无标题笔记'
}

function parseTimestamp(value: string): Date | null {
  const date = /^\d+$/.test(value) ? new Date(Number(value)) : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

function updatedLabel(value: string): string {
  const date = parseTimestamp(value)
  if (!date) return ''
  const now = new Date()
  if (date.toDateString() === now.toDateString()) {
    return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  }
  return `${date.getMonth() + 1}月${date.getDate()}日`
}

function noteMetaLabel(value: string): string {
  const date = parseTimestamp(value)
  if (!date) return ''
  const now = new Date()
  const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const dateStart = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
  const dayDiff = Math.round((todayStart - dateStart) / 86_400_000)
  if (dayDiff === 0) return `今天 ${time} 更新`
  if (dayDiff === 1) return `昨天 ${time} 更新`
  if (date.getFullYear() === now.getFullYear()) {
    return `${date.getMonth() + 1}月${date.getDate()}日 ${time} 更新`
  }
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 ${time} 更新`
}

const selectedNote = computed(
  () => workspace.notes.find((note) => note.id === selectedNoteId.value) ?? null
)
function selectSmartView(view: SmartView): void {
  activeSmartView.value = view
  plusMenuOpen.value = false
  closeMenu()
  recomputeSmartViewNotes()
}

function isFavorite(noteId: string | null | undefined): boolean {
  return Boolean(noteId && favorites.value[noteId] === true)
}

function toggleFavorite(noteId: string): void {
  const next = { ...favorites.value }
  if (next[noteId]) delete next[noteId]
  else next[noteId] = true
  favorites.value = next
}

const folderIds = computed(() => new Set(workspace.noteFolders.map((folder) => folder.id)))

const childFolders = computed(() => {
  const map = new Map<string, NoteFolder[]>()
  for (const folder of workspace.noteFolders) {
    const parent =
      folder.parentId && folderIds.value.has(folder.parentId) ? folder.parentId : 'root'
    const bucket = map.get(parent) ?? []
    bucket.push(folder)
    map.set(parent, bucket)
  }
  for (const bucket of map.values()) {
    bucket.sort(
      (left, right) =>
        left.sortOrder - right.sortOrder ||
        left.name.localeCompare(right.name, 'zh') ||
        left.id.localeCompare(right.id)
    )
  }
  return map
})

const notesByFolder = computed(() => {
  const map = new Map<string, Note[]>()
  for (const note of workspace.notes) {
    const folder = note.folderId && folderIds.value.has(note.folderId) ? note.folderId : 'root'
    const bucket = map.get(folder) ?? []
    bucket.push(note)
    map.set(folder, bucket)
  }
  for (const bucket of map.values()) {
    bucket.sort(
      (left, right) =>
        displayTitle(left).localeCompare(displayTitle(right), 'zh') ||
        left.id.localeCompare(right.id)
    )
  }
  return map
})

const treeRows = computed<TreeRow[]>(() => {
  const rows: TreeRow[] = []
  const appendFolder = (folder: NoteFolder, depth: number): void => {
    rows.push({ key: `folder:${folder.id}`, kind: 'folder', depth, folder })
    if (collapsedFolders.value[folder.id]) return
    for (const note of notesByFolder.value.get(folder.id) ?? []) {
      rows.push({ key: `note:${note.id}`, kind: 'note', depth: depth + 1, note })
    }
    for (const child of childFolders.value.get(folder.id) ?? []) {
      appendFolder(child, depth + 1)
    }
  }
  const rootFolders = childFolders.value.get('root') ?? []
  for (const folder of rootFolders) appendFolder(folder, 0)
  const rootNotes = notesByFolder.value.get('root') ?? []
  if (rootNotes.length > 0) {
    if (rootFolders.length > 0) {
      rows.push({ key: 'label:root', kind: 'label', depth: 0, label: '未分类' })
    }
    for (const note of rootNotes) {
      rows.push({ key: `note:${note.id}`, kind: 'note', depth: 0, note })
    }
  }
  return rows
})

const smartViewTitle = computed(() =>
  SMART_VIEWS.find((item) => item.id === activeSmartView.value)?.label ?? ''
)

const smartViewNotes = ref<Note[]>([])
let smartListTimer: ReturnType<typeof setTimeout> | null = null
let smartListIdle: number | null = null

function cancelSmartListRefresh(): void {
  if (smartListTimer !== null) {
    clearTimeout(smartListTimer)
    smartListTimer = null
  }
  if (
    smartListIdle !== null &&
    typeof window !== 'undefined' &&
    typeof window.cancelIdleCallback === 'function'
  ) {
    window.cancelIdleCallback(smartListIdle)
    smartListIdle = null
  }
}

function computeSmartViewNotes(): Note[] {
  const sorted = [...workspace.notes].sort((left, right) => {
    const leftTime = parseTimestamp(left.updatedAt)?.getTime() ?? 0
    const rightTime = parseTimestamp(right.updatedAt)?.getTime() ?? 0
    return rightTime - leftTime || left.id.localeCompare(right.id)
  })
  switch (activeSmartView.value) {
    case 'all':
      return sorted
    case 'recent':
      return sorted.slice(0, 12)
    case 'favorites':
      return sorted.filter((note) => favorites.value[note.id] === true)
    case 'trash':
      return [...workspace.trashNotes].sort(
        (left, right) =>
          (right.deletedAt ?? '').localeCompare(left.deletedAt ?? '') ||
          left.id.localeCompare(right.id)
      )
    default:
      return []
  }
}

function recomputeSmartViewNotes(): void {
  cancelSmartListRefresh()
  smartViewNotes.value =
    activeSmartView.value === 'all' ? [] : computeSmartViewNotes()
}

// Note list index updates run during idle time so background saves never block typing.
function scheduleSmartListRefresh(): void {
  cancelSmartListRefresh()
  if (activeSmartView.value === 'all') return
  smartListTimer = setTimeout(() => {
    smartListTimer = null
    const run = () => {
      smartListIdle = null
      if (activeSmartView.value !== 'all') smartViewNotes.value = computeSmartViewNotes()
    }
    if (
      typeof window !== 'undefined' &&
      typeof window.requestIdleCallback === 'function'
    ) {
      smartListIdle = window.requestIdleCallback(run, { timeout: 500 })
    } else {
      run()
    }
  }, 100)
}

watch([() => workspace.notes, () => workspace.trashNotes, favorites], () => {
  if (activeSmartView.value !== 'all') scheduleSmartListRefresh()
})

function folderRowPadding(depth: number): string {
  return `${6 + depth * 14}px`
}

function noteRowPadding(depth: number): string {
  return `${28 + Math.max(0, depth - 1) * 14}px`
}

function folderLabel(folderId: string | null): string {
  const path = folderPath(workspace.noteFolders, folderId)
  return path.length > 0 ? path.map((folder) => folder.name).join(' / ') : '未分类'
}

const breadcrumbText = computed(() => {
  const note = selectedNote.value
  if (!note) return ''
  const title = draftTitle.value.trim() || '无标题笔记'
  return `${folderLabel(note.folderId)} / ${title}`
})

const wordCount = ref(0)
let wordCountTimer: ReturnType<typeof setTimeout> | null = null
let wordCountIdle: number | null = null

function cancelWordCountUpdate(): void {
  if (wordCountTimer !== null) {
    clearTimeout(wordCountTimer)
    wordCountTimer = null
  }
  if (
    wordCountIdle !== null &&
    typeof window !== 'undefined' &&
    typeof window.cancelIdleCallback === 'function'
  ) {
    window.cancelIdleCallback(wordCountIdle)
    wordCountIdle = null
  }
}

// Full-content word count is derived asynchronously to keep the input path light.
function scheduleWordCount(value: string): void {
  cancelWordCountUpdate()
  wordCountTimer = setTimeout(() => {
    wordCountTimer = null
    const run = () => {
      wordCountIdle = null
      wordCount.value = markdownWordCount(value)
    }
    if (
      typeof window !== 'undefined' &&
      typeof window.requestIdleCallback === 'function'
    ) {
      wordCountIdle = window.requestIdleCallback(run, { timeout: 400 })
    } else {
      run()
    }
  }, 120)
}

watch(
  [draftContent, selectedNoteId],
  ([content]) => {
    scheduleWordCount(content)
  },
  { immediate: true }
)

const noteErrorText = computed(() => {
  switch (workspace.noteError) {
    case 'INVALID_NOTE':
      return '标题和内容需要至少保留一项（标题最多 200 字，正文最多 20000 字）。'
    case 'VERSION_CONFLICT':
      return '这篇笔记刚被修改过，请重试保存。'
    case 'INVALID_NOTE_FOLDER':
      return '目录名称需要 1–60 个字，且父级目录必须存在。'
    case 'NOTE_FOLDER_NOT_FOUND':
      return '目录不存在或已被删除。'
    case 'NOTE_NOT_FOUND':
      return '笔记不存在或已被删除。'
    default:
      return workspace.noteError ? `笔记操作失败（${workspace.noteError}）` : ''
  }
})

const moveTargets = computed<Array<{ id: string; name: string; depth: number }>>(() => {
  const targets: Array<{ id: string; name: string; depth: number }> = []
  const append = (parentId: string, depth: number): void => {
    for (const folder of childFolders.value.get(parentId) ?? []) {
      targets.push({ id: folder.id, name: folder.name, depth })
      append(folder.id, depth + 1)
    }
  }
  append('root', 0)
  return targets
})

const menuStyle = computed(() => {
  if (!menu.value) return {}
  const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 1280
  const viewportHeight = typeof window !== 'undefined' ? window.innerHeight : 800
  return {
    left: `${Math.max(8, Math.min(menu.value.x, viewportWidth - 184))}px`,
    top: `${Math.max(8, Math.min(menu.value.y, viewportHeight - 172))}px`
  }
})

/* ------------------------------------------------------------------ */
/* Directory interactions                                              */
/* ------------------------------------------------------------------ */

function expandAncestors(folderId: string | null): void {
  let current = folderId
    ? workspace.noteFolders.find((folder) => folder.id === folderId)
    : undefined
  const next = { ...collapsedFolders.value }
  const seen = new Set<string>()
  while (current && !seen.has(current.id)) {
    seen.add(current.id)
    delete next[current.id]
    current = current.parentId
      ? workspace.noteFolders.find((folder) => folder.id === current?.parentId)
      : undefined
  }
  collapsedFolders.value = next
}

function expandFolder(folderId: string): void {
  if (!collapsedFolders.value[folderId]) return
  const next = { ...collapsedFolders.value }
  delete next[folderId]
  collapsedFolders.value = next
}

function toggleFolderCollapsed(folderId: string): void {
  const next = { ...collapsedFolders.value }
  if (next[folderId]) delete next[folderId]
  else next[folderId] = true
  collapsedFolders.value = next
}

function onFolderClick(folder: NoteFolder): void {
  selectedFolderId.value = folder.id
  toggleFolderCollapsed(folder.id)
  closeMenu()
}

function openFolderMenu(event: MouseEvent, folder: NoteFolder): void {
  event.stopPropagation()
  plusMenuOpen.value = false
  selectedFolderId.value = folder.id
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
  menu.value = { kind: 'folder', folderId: folder.id, x: rect.left, y: rect.bottom + 4 }
}

function openNoteMenu(event: MouseEvent, note: Note): void {
  event.stopPropagation()
  plusMenuOpen.value = false
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
  menu.value = { kind: 'note', noteId: note.id, x: rect.left, y: rect.bottom + 4 }
}

function menuNote(): Note | null {
  const current = menu.value
  if (!current || current.kind !== 'note') return null
  return workspace.notes.find((note) => note.id === current.noteId) ?? null
}

function menuFolder(): NoteFolder | null {
  const current = menu.value
  if (!current || current.kind !== 'folder') return null
  return workspace.noteFolders.find((folder) => folder.id === current.folderId) ?? null
}

function closeMenu(): void {
  menu.value = null
  plusMenuOpen.value = false
}

function togglePlusMenu(): void {
  menu.value = null
  plusMenuOpen.value = !plusMenuOpen.value
}

function createNoteFromPlus(): void {
  plusMenuOpen.value = false
  void createNote()
}

function createFolderFromPlus(): void {
  plusMenuOpen.value = false
  void startCreateFolder(null)
}

async function startCreateFolder(parentId: string | null): Promise<void> {
  closeMenu()
  activeSmartView.value = 'all'
  if (parentId) expandFolder(parentId)
  folderDraft.value = { mode: 'create', parentId, name: '' }
  await nextTick()
  folderInput.value?.focus()
}

async function startRenameFolder(folder: NoteFolder): Promise<void> {
  closeMenu()
  folderDraft.value = { mode: 'rename', id: folder.id, parentId: folder.parentId, name: folder.name }
  await nextTick()
  folderInput.value?.focus()
  folderInput.value?.select()
}

function cancelFolderDraft(): void {
  folderDraft.value = null
}

async function commitFolderDraft(): Promise<void> {
  const draft = folderDraft.value
  if (!draft) return
  const name = draft.name.trim()
  if (name === '') {
    folderDraft.value = null
    return
  }
  if (draft.mode === 'create') {
    const folder = await workspace.createNoteFolder(name, draft.parentId)
    if (!folder) return
    folderDraft.value = null
    expandFolder(folder.id)
    selectedFolderId.value = folder.id
    return
  }
  if (draft.id) {
    const ok = await workspace.renameNoteFolder(draft.id, name)
    if (!ok) return
  }
  folderDraft.value = null
}

/* ------------------------------------------------------------------ */
/* Note editing & auto-save                                            */
/* ------------------------------------------------------------------ */

function saveErrorText(code: string | null): string {
  switch (code) {
    case 'INVALID_NOTE':
      return '标题和内容需要至少保留一项'
    case 'VERSION_CONFLICT':
      return '这篇笔记刚被修改过，请重试保存'
    case 'NOTE_NOT_FOUND':
      return '笔记不存在或已删除'
    default:
      return code ? `保存失败（${code}）` : '保存失败，请重试'
  }
}

function markDirty(): void {
  dirty.value = true
  saveState.value = 'unsaved'
  saveError.value = null
  if (saveTimer !== null) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    saveTimer = null
    void commitDraft(false)
  }, AUTO_SAVE_DELAY_MS)
}

function onTitleInput(): void {
  markDirty()
}

function onEditorUpdate(value: string): void {
  draftContent.value = value
  markDirty()
}

function onHistoryChange(undo: boolean, redo: boolean): void {
  canUndo.value = undo
  canRedo.value = redo
}

function onEditorModeChange(mode: 'wysiwyg' | 'source'): void {
  editorMode.value = mode
}

async function commitDraft(flushEditor: boolean): Promise<boolean> {
  if (flushEditor) editorRef.value?.flush()
  if (saveTimer !== null) {
    clearTimeout(saveTimer)
    saveTimer = null
  }
  const noteId = selectedNoteId.value
  if (!noteId) return true
  if (!dirty.value && saveState.value === 'saved') return true
  const title = draftTitle.value.trim()
  const content = draftContent.value
  if (title.length === 0 && content.trim().length === 0) {
    saveState.value = 'error'
    saveError.value = '标题和内容需要至少保留一项'
    return false
  }
  if (inFlight) await inFlight
  const latest = workspace.notes.find((note) => note.id === noteId)
  if (!latest) return false
  if (latest.title === title && latest.content === content) {
    dirty.value = false
    saveState.value = 'saved'
    saveError.value = null
    return true
  }
  saveState.value = 'saving'
  saveError.value = null
  const request = workspace.editNote(noteId, latest.version, { title, content })
  inFlight = request
  const ok = await request
  inFlight = null
  if (selectedNoteId.value !== noteId) return ok
  if (ok) {
    const saved = workspace.notes.find((note) => note.id === noteId)
    if (saved && saved.title === draftTitle.value.trim() && saved.content === draftContent.value) {
      dirty.value = false
      saveState.value = 'saved'
    } else {
      dirty.value = true
      saveState.value = 'unsaved'
    }
    saveError.value = null
  } else {
    saveState.value = 'error'
    saveError.value = saveErrorText(workspace.noteError)
  }
  return ok
}

async function flushPending(): Promise<void> {
  if (!selectedNoteId.value) return
  await commitDraft(true)
}

function handleEditorSave(): void {
  void flushPending()
}

function loadNoteIntoEditor(note: Note): void {
  selectedNoteId.value = note.id
  selectedFolderId.value = note.folderId
  draftTitle.value = note.title
  draftContent.value = note.content
  dirty.value = false
  saveState.value = 'saved'
  saveError.value = null
  canUndo.value = false
  canRedo.value = false
  editorMode.value = 'wysiwyg'
}

async function selectNote(noteId: string): Promise<void> {
  closeMenu()
  if (selectedNoteId.value === noteId) return
  await flushPending()
  const note = workspace.notes.find((candidate) => candidate.id === noteId)
  if (!note) return
  loadNoteIntoEditor(note)
  expandAncestors(note.folderId)
}

async function createNote(folderIdOverride?: string | null): Promise<void> {
  closeMenu()
  await flushPending()
  const folderId = folderIdOverride === undefined ? selectedFolderId.value : folderIdOverride
  const created = await workspace.addNote('无标题笔记', '', null, folderId)
  if (!created) return
  selectSmartView('all')
  loadNoteIntoEditor(created)
  expandAncestors(folderId)
  await nextTick()
  titleInput.value?.focus()
  titleInput.value?.select()
}

async function createNoteFromMenu(): Promise<void> {
  const folder = menuFolder()
  closeMenu()
  if (folder) await createNote(folder.id)
}

function openMoveDialogFromMenu(): void {
  const note = menuNote()
  closeMenu()
  if (note) movingNote.value = note
}

function deleteNoteFromMenu(): void {
  const note = menuNote()
  closeMenu()
  if (note) deletingNote.value = note
}

function deleteFolderFromMenu(): void {
  const folder = menuFolder()
  closeMenu()
  if (folder) deletingFolder.value = folder
}

function pickFallbackNote(excludeId: string): Note | null {
  return (
    workspace.notes
      .filter((note) => note.id !== excludeId)
      .sort((left, right) => {
        const leftTime = parseTimestamp(left.updatedAt)?.getTime() ?? 0
        const rightTime = parseTimestamp(right.updatedAt)?.getTime() ?? 0
        return rightTime - leftTime
      })[0] ?? null
  )
}

async function confirmDeleteNote(): Promise<void> {
  const note = deletingNote.value
  deletingNote.value = null
  if (!note) return
  if (note.id === selectedNoteId.value) {
    if (saveTimer !== null) {
      clearTimeout(saveTimer)
      saveTimer = null
    }
    dirty.value = false
  }
  const latest = workspace.notes.find((candidate) => candidate.id === note.id) ?? note
  const ok = await workspace.deleteNote(latest)
  if (!ok) {
    if (note.id === selectedNoteId.value) {
      saveState.value = 'error'
      saveError.value = saveErrorText(workspace.noteError)
    }
    return
  }
  if (favorites.value[note.id]) {
    const next = { ...favorites.value }
    delete next[note.id]
    favorites.value = next
  }
  if (note.id === selectedNoteId.value) {
    selectedNoteId.value = null
    draftTitle.value = ''
    draftContent.value = ''
    const fallback = pickFallbackNote(note.id)
    if (fallback) await selectNote(fallback.id)
  }
}

async function restoreTrashedNote(note: Note): Promise<void> {
  const restored = await workspace.restoreNote(note.id)
  if (!restored) return
  expandAncestors(restored.folderId)
  selectedFolderId.value = restored.folderId
  recomputeSmartViewNotes()
}

async function confirmPurgeNote(): Promise<void> {
  const note = permanentlyDeletingNote.value
  permanentlyDeletingNote.value = null
  if (!note) return
  const ok = await workspace.purgeNote(note.id)
  if (ok) recomputeSmartViewNotes()
}

async function confirmEmptyTrash(): Promise<void> {
  emptyingTrash.value = false
  const ok = await workspace.emptyNoteTrash()
  if (ok) recomputeSmartViewNotes()
}

async function confirmDeleteFolder(): Promise<void> {
  const folder = deletingFolder.value
  deletingFolder.value = null
  if (!folder) return
  const ok = await workspace.deleteNoteFolder(folder.id)
  if (!ok) return
  if (selectedFolderId.value === folder.id) {
    selectedFolderId.value = folder.parentId
  }
  const note = selectedNote.value
  if (note) selectedFolderId.value = note.folderId
}

function onMoveCancel(event: Event): void {
  event.preventDefault()
  movingNote.value = null
}

async function moveTo(folderId: string | null): Promise<void> {
  const note = movingNote.value
  if (!note) return
  const ok = await workspace.moveNoteToFolder(note.id, folderId)
  if (!ok) return
  if (selectedNoteId.value === note.id) selectedFolderId.value = folderId
  expandAncestors(folderId)
  movingNote.value = null
}

watch(movingNote, async (note) => {
  await nextTick()
  if (!moveDialog.value) return
  if (note && !moveDialog.value.open) moveDialog.value.showModal()
  else if (!note && moveDialog.value.open) moveDialog.value.close()
})

async function onMoveDialogClose(): Promise<void> {
  // closed by native close (Esc) or completed move
  if (movingNote.value && moveDialog.value && !moveDialog.value.open) {
    movingNote.value = null
  }
}

/* ------------------------------------------------------------------ */
/* Lifecycle                                                           */
/* ------------------------------------------------------------------ */

watch(
  () => workspace.notes,
  (notes) => {
    if (!selectedNoteId.value) return
    const stillThere = notes.some((note) => note.id === selectedNoteId.value)
    if (!stillThere && !deletingNote.value) {
      selectedNoteId.value = null
      draftTitle.value = ''
      draftContent.value = ''
      dirty.value = false
      saveState.value = 'saved'
    }
  }
)

watch(
  () => shell.newNoteRequest,
  () => {
    void createNote()
  }
)

onMounted(() => {
  void workspace.refreshNotes()
})

onBeforeUnmount(() => {
  // Flush the editor synchronously while the child component is still mounted.
  if (selectedNoteId.value) void commitDraft(true)
  if (saveTimer !== null) {
    clearTimeout(saveTimer)
    saveTimer = null
  }
  cancelWordCountUpdate()
  cancelSmartListRefresh()
})

function setFolderInput(el: Element | ComponentPublicInstance | null): void {
  if (el instanceof HTMLInputElement) folderInput.value = el
}

async function startRenameFromMenu(folder: NoteFolder | null): Promise<void> {
  if (folder) await startRenameFolder(folder)
}
</script>

<template>
  <div class="-mt-8 flex h-[calc(100%+2rem)] min-h-0 w-full bg-[var(--panel)]">
    <aside
      v-if="!noteSidebarCollapsed"
      class="flex h-full min-h-0 w-[240px] shrink-0 flex-col border-r border-[var(--border)] bg-[var(--list-bg)] pt-4"
      aria-label="笔记侧栏"
    >
      <header class="relative flex shrink-0 items-center px-3.5 pt-2 pb-2">
        <h1 class="m-0 text-[16px] font-bold tracking-[-0.01em] text-[var(--text)]">笔记</h1>
        <button
          type="button"
          class="ml-auto grid size-7 place-items-center rounded-md text-[var(--text-secondary)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
          aria-label="新建"
          aria-haspopup="menu"
          :aria-expanded="plusMenuOpen"
          title="新建"
          @click="togglePlusMenu"
        >
          <Plus :size="16" aria-hidden="true" />
        </button>
        <div
          v-if="plusMenuOpen"
          class="absolute top-[38px] right-2.5 z-50 w-[140px] rounded-xl border border-[var(--border)] bg-[var(--panel-raised)] p-1 shadow-[var(--shadow-overlay)]"
          role="menu"
          aria-label="新建"
        >
          <button
            type="button"
            role="menuitem"
            class="flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-left text-[12.5px] text-[var(--text)] transition-colors hover:bg-[var(--fill)]"
            @click="createNoteFromPlus"
          >
            <SquarePen :size="14" class="text-[var(--text-muted)]" aria-hidden="true" />
            新建笔记
          </button>
          <button
            type="button"
            role="menuitem"
            class="flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-left text-[12.5px] text-[var(--text)] transition-colors hover:bg-[var(--fill)]"
            @click="createFolderFromPlus"
          >
            <FolderPlus :size="14" class="text-[var(--text-muted)]" aria-hidden="true" />
            新建笔记本
          </button>
        </div>
      </header>

      <nav class="shrink-0 px-2" aria-label="笔记视图">
        <ul class="m-0 flex list-none flex-col gap-0.5 p-0">
          <li v-for="item in SMART_VIEWS" :key="item.id">
            <button
              type="button"
              :class="
                cn(
                  'h-8 w-full rounded-lg px-3 text-left text-[13px] transition-colors',
                  activeSmartView === item.id
                    ? 'bg-[var(--fill-strong)] font-medium text-[var(--text)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--fill)] hover:text-[var(--text)]'
                )
              "
              :aria-pressed="activeSmartView === item.id"
              @click="selectSmartView(item.id)"
            >
              {{ item.label }}
            </button>
          </li>
        </ul>
      </nav>

      <div class="mx-3 my-2.5 shrink-0 border-t border-[var(--border)]" />

      <div class="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        <template v-if="activeSmartView === 'all'">
        <p class="m-0 shrink-0 px-2 pt-0.5 pb-1 text-[11px] text-[var(--text-soft)]">笔记本</p>
        <div
          v-if="folderDraft?.mode === 'create' && folderDraft.parentId === null"
          class="mb-0.5 flex items-center rounded-lg py-1 pr-1 pl-[28px]"
        >
          <input
            :ref="setFolderInput"
            v-model="folderDraft.name"
            type="text"
            maxlength="60"
            placeholder="笔记本名称"
            aria-label="新笔记本名称"
            class="h-7 min-w-0 flex-1 rounded-md border border-[var(--accent)] bg-[var(--panel)] px-2 text-[12.5px] text-[var(--text)] outline-none"
            @keydown.enter.prevent="commitFolderDraft"
            @keydown.esc.prevent="cancelFolderDraft"
            @blur="commitFolderDraft"
          />
        </div>

        <ul
          v-if="treeRows.length > 0 || folderDraft"
          class="m-0 flex list-none flex-col gap-0.5 p-0"
        >
          <template v-for="row in treeRows" :key="row.key">
            <li v-if="row.kind === 'label'">
              <p class="m-0 px-2 pt-2 pb-1 text-[10.5px] text-[var(--text-soft)]">
                {{ row.label }}
              </p>
            </li>

            <template v-else-if="row.kind === 'folder' && row.folder">
              <li>
                <div
                  :class="
                    cn(
                      'group flex h-8 items-center gap-1.5 rounded-lg pr-1 transition-colors',
                      selectedFolderId === row.folder.id
                        ? 'text-[var(--text)]'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--fill)] hover:text-[var(--text)]'
                    )
                  "
                  :style="{ paddingLeft: folderRowPadding(row.depth) }"
                >
                  <button
                    type="button"
                    class="grid size-4 shrink-0 place-items-center rounded text-[var(--text-soft)] transition-colors hover:text-[var(--text)]"
                    :aria-label="`${collapsedFolders[row.folder.id] ? '展开' : '折叠'}笔记本 ${row.folder.name}`"
                    :aria-expanded="!collapsedFolders[row.folder.id]"
                    @click.stop="toggleFolderCollapsed(row.folder.id)"
                  >
                    <ChevronRight
                      :size="12"
                      :class="
                        cn(
                          'transition-transform duration-150',
                          !collapsedFolders[row.folder.id] && 'rotate-90'
                        )
                      "
                      aria-hidden="true"
                    />
                  </button>
                  <template
                    v-if="folderDraft?.mode === 'rename' && folderDraft.id === row.folder.id"
                  >
                    <input
                      :ref="setFolderInput"
                      v-model="folderDraft.name"
                      type="text"
                      maxlength="60"
                      aria-label="笔记本名称"
                      class="h-7 min-w-0 flex-1 rounded-md border border-[var(--accent)] bg-[var(--panel)] px-2 text-[12.5px] text-[var(--text)] outline-none"
                      @click.stop
                      @keydown.enter.prevent="commitFolderDraft"
                      @keydown.esc.prevent="cancelFolderDraft"
                      @blur="commitFolderDraft"
                    />
                  </template>
                  <template v-else>
                    <button
                      type="button"
                      class="min-w-0 flex-1 truncate py-1 text-left text-[13px]"
                      :title="row.folder.name"
                      @click.stop="onFolderClick(row.folder)"
                    >
                      {{ row.folder.name }}
                    </button>
                    <button
                      type="button"
                      class="grid size-5 shrink-0 place-items-center rounded text-[var(--text-muted)] opacity-0 transition-[opacity,background-color,color] group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[var(--fill-strong)] hover:text-[var(--text)]"
                      :aria-label="`笔记本 ${row.folder.name} 操作`"
                      aria-haspopup="menu"
                      @click.stop="openFolderMenu($event, row.folder)"
                    >
                      <Ellipsis :size="12" aria-hidden="true" />
                    </button>
                  </template>
                </div>
              </li>
              <li
                v-if="
                  folderDraft?.mode === 'create' && folderDraft.parentId === row.folder.id
                "
              >
                <div
                  class="flex items-center rounded-lg py-1 pr-1"
                  :style="{ paddingLeft: noteRowPadding(row.depth + 1) }"
                >
                  <input
                    :ref="setFolderInput"
                    v-model="folderDraft.name"
                    type="text"
                    maxlength="60"
                    placeholder="子笔记本名称"
                    aria-label="新子笔记本名称"
                    class="h-7 min-w-0 flex-1 rounded-md border border-[var(--accent)] bg-[var(--panel)] px-2 text-[12.5px] text-[var(--text)] outline-none"
                    @keydown.enter.prevent="commitFolderDraft"
                    @keydown.esc.prevent="cancelFolderDraft"
                    @blur="commitFolderDraft"
                  />
                </div>
              </li>
            </template>

            <li v-else-if="row.kind === 'note' && row.note">
              <div
                :class="
                  cn(
                    'group flex h-8 items-center rounded-lg pr-1 transition-colors',
                    selectedNoteId === row.note.id
                      ? 'bg-[var(--fill-strong)] font-medium text-[var(--text)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--fill)] hover:text-[var(--text)]'
                  )
                "
                :style="{ paddingLeft: noteRowPadding(row.depth) }"
              >
                <button
                  type="button"
                  class="min-w-0 flex-1 truncate py-1 text-left text-[13px]"
                  :title="displayTitle(row.note)"
                  :aria-current="selectedNoteId === row.note.id ? 'page' : undefined"
                  @click="selectNote(row.note.id)"
                >
                  {{ displayTitle(row.note) }}
                </button>
                <button
                  type="button"
                  class="grid size-5 shrink-0 place-items-center rounded text-[var(--text-muted)] opacity-0 transition-[opacity,background-color,color] group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[var(--fill-strong)] hover:text-[var(--text)]"
                  :aria-label="`笔记 ${displayTitle(row.note)} 操作`"
                  aria-haspopup="menu"
                  @click.stop="openNoteMenu($event, row.note)"
                >
                  <Ellipsis :size="12" aria-hidden="true" />
                </button>
              </div>
            </li>
          </template>
        </ul>

        <div v-else class="px-3 py-6 text-center">
          <p class="m-0 text-[12.5px] text-[var(--text-secondary)]">还没有笔记</p>
          <p class="m-0 mt-1 text-[11.5px] leading-5 text-[var(--text-muted)]">
            点击右上角 + 新建笔记或笔记本
          </p>
        </div>
        </template>

        <template v-else>
            <p
              class="m-0 flex items-center justify-between gap-2 px-2 pt-0.5 pb-1 text-[11px] text-[var(--text-soft)]"
            >
              <span>{{ smartViewTitle }}</span>
              <span class="inline-flex items-center gap-1.5">
                <span class="tabular-nums">{{ smartViewNotes.length }} 篇</span>
                <button
                  v-if="activeSmartView === 'trash' && smartViewNotes.length > 0"
                  type="button"
                  class="rounded px-1 py-0.5 text-[10.5px] font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                  @click="emptyingTrash = true"
                >
                  清空
                </button>
              </span>
            </p>
            <ul
              v-if="smartViewNotes.length > 0"
              class="m-0 flex list-none flex-col gap-0.5 p-0"
            >
              <li v-for="note in smartViewNotes" :key="note.id">
                <div
                  v-if="activeSmartView === 'trash'"
                  class="group flex items-center gap-1 rounded-lg pr-1 text-[var(--text-secondary)] transition-colors hover:bg-[var(--fill)]"
                >
                  <span class="min-w-0 flex-1 py-1.5 pl-2">
                    <span
                      class="block truncate text-[12.5px] text-[var(--text)]"
                      :title="displayTitle(note)"
                    >
                      {{ displayTitle(note) }}
                    </span>
                    <span class="mt-0.5 block truncate text-[10.5px] text-[var(--text-soft)]">
                      {{ note.deletedAt ? noteMetaLabel(note.deletedAt).replace('更新', '删除') : '' }}
                      <template v-if="note.folderId"> · {{ folderLabel(note.folderId) }}</template>
                    </span>
                  </span>
                  <button
                    type="button"
                    class="grid size-6 shrink-0 place-items-center rounded text-[var(--text-muted)] transition-colors hover:bg-[var(--fill-strong)] hover:text-[var(--text)]"
                    :aria-label="`恢复笔记 ${displayTitle(note)}`"
                    title="恢复"
                    @click="restoreTrashedNote(note)"
                  >
                    <RotateCcw :size="12" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    class="grid size-6 shrink-0 place-items-center rounded text-[var(--text-muted)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                    :aria-label="`彻底删除笔记 ${displayTitle(note)}`"
                    title="彻底删除"
                    @click="permanentlyDeletingNote = note"
                  >
                    <Trash2 :size="12" aria-hidden="true" />
                  </button>
                </div>
                <div
                  v-else
                  :class="
                    cn(
                      'group flex items-center gap-1 rounded-lg pr-1 transition-colors',
                      selectedNoteId === note.id
                        ? 'bg-[var(--fill-strong)] text-[var(--text)]'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--fill)] hover:text-[var(--text)]'
                    )
                  "
                >
                  <button
                    type="button"
                    class="min-w-0 flex-1 truncate py-1.5 pl-2 text-left text-[12.5px]"
                    :class="selectedNoteId === note.id && 'font-medium'"
                    :title="displayTitle(note)"
                    @click="selectNote(note.id)"
                  >
                    {{ displayTitle(note) }}
                  </button>
                  <span class="shrink-0 text-[10.5px] tabular-nums text-[var(--text-soft)]">
                    {{ updatedLabel(note.updatedAt) }}
                  </span>
                </div>
              </li>
            </ul>
            <p v-else class="m-0 px-2 pt-1 pb-2 text-[11.5px] leading-5 text-[var(--text-muted)]">
              {{
                activeSmartView === 'trash'
                  ? '回收站为空，删除的笔记会先移到这里。'
                  : activeSmartView === 'favorites'
                    ? '还没有收藏的笔记。'
                    : activeSmartView === 'recent'
                      ? '还没有最近编辑的笔记。'
                      : '还没有笔记。'
              }}
            </p>
        </template>

        <p
          v-if="noteErrorText"
          class="m-0 mt-3 rounded-lg bg-[var(--danger-soft)] px-2.5 py-2 text-[11.5px] leading-5 text-[var(--danger)]"
          role="alert"
        >
          {{ noteErrorText }}
        </p>
      </div>
    </aside>

    <section class="flex h-full min-h-0 min-w-0 flex-1 flex-col bg-[var(--panel)] pt-8">
      <div
        v-if="selectedNote"
        class="flex shrink-0 items-center gap-2 px-7 pt-0 text-[11.5px] text-[var(--text-muted)]"
      >
        <button
          type="button"
          class="grid size-7 shrink-0 place-items-center rounded-md text-[var(--text-secondary)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
          :aria-label="noteSidebarCollapsed ? '展开左栏' : '收起左栏'"
          :aria-expanded="!noteSidebarCollapsed"
          :title="noteSidebarCollapsed ? '展开左栏' : '收起左栏'"
          @click="toggleNoteSidebar()"
        >
          <component
            :is="noteSidebarCollapsed ? PanelLeftOpen : PanelLeftClose"
            :size="14"
            aria-hidden="true"
          />
        </button>
        <span class="min-w-0 truncate">{{ breadcrumbText }}</span>
          <div class="ml-auto flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              class="grid size-7 place-items-center rounded-md transition-colors hover:bg-[var(--fill)]"
              :class="
                isFavorite(selectedNote.id)
                  ? 'text-[#d9a441]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text)]'
              "
              :aria-label="isFavorite(selectedNote.id) ? '取消收藏' : '收藏笔记'"
              :aria-pressed="isFavorite(selectedNote.id)"
              :title="isFavorite(selectedNote.id) ? '取消收藏' : '收藏笔记'"
              @click="toggleFavorite(selectedNote.id)"
            >
              <Star
                :size="14"
                :fill="isFavorite(selectedNote.id) ? 'currentColor' : 'none'"
                aria-hidden="true"
              />
            </button>
            <button
              type="button"
              class="grid size-7 place-items-center rounded-md text-[var(--text-secondary)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)] disabled:cursor-default disabled:opacity-35 disabled:hover:bg-transparent"
              :disabled="!canUndo"
              aria-label="撤销"
              title="撤销 (Ctrl+Z)"
              @click="editorRef?.undo()"
            >
              <Undo2 :size="14" aria-hidden="true" />
            </button>
            <button
              type="button"
              class="grid size-7 place-items-center rounded-md text-[var(--text-secondary)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)] disabled:cursor-default disabled:opacity-35 disabled:hover:bg-transparent"
              :disabled="!canRedo"
              aria-label="重做"
              title="重做 (Ctrl+Y)"
              @click="editorRef?.redo()"
            >
              <Redo2 :size="14" aria-hidden="true" />
            </button>
          </div>
      </div>

      <template v-if="selectedNote">
        <div class="shrink-0 px-7 pt-4">
          <div class="mx-auto w-full max-w-[820px]">
            <input
              ref="titleInput"
              v-model="draftTitle"
              type="text"
              maxlength="200"
              placeholder="无标题笔记"
              aria-label="笔记标题"
              class="w-full border-0 bg-transparent p-0 text-[30px] leading-[1.25] font-bold tracking-[-0.03em] text-[var(--text)] outline-none placeholder:text-[var(--text-soft)]"
              @input="onTitleInput"
            />
            <div class="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[var(--text-muted)]">
              <span>{{ noteMetaLabel(selectedNote.updatedAt) }}</span>
              <span aria-hidden="true">·</span>
              <span class="truncate"># {{ folderLabel(selectedNote.folderId) }}</span>
              <span v-if="selectedNote.taskId" class="truncate"># 关联任务</span>
            </div>
          </div>
        </div>

        <div class="mt-3 min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-7">
          <div class="mx-auto h-full w-full max-w-[820px]">
            <MarkdownEditor
              ref="editorRef"
              :model-value="draftContent"
              :note-key="selectedNote.id"
              @update:model-value="onEditorUpdate"
              @save="handleEditorSave"
              @history-change="onHistoryChange"
              @mode-change="onEditorModeChange"
            />
          </div>
        </div>

        <footer
          class="flex h-9 shrink-0 items-center justify-between gap-3 border-t border-[var(--border)] px-6 text-[11px] text-[var(--text-muted)]"
        >
          <span class="inline-flex min-w-0 items-center gap-1.5">
            <template v-if="saveState === 'saving'">
              <span
                class="size-2 animate-pulse rounded-full bg-[var(--accent)]"
                aria-hidden="true"
              />
              保存中…
            </template>
            <span v-else-if="saveState === 'error'" class="truncate text-[var(--danger)]" role="alert">
              {{ saveError || '保存失败' }}
            </span>
            <span v-else-if="saveState === 'unsaved'">有未保存更改</span>
            <span v-else class="inline-flex items-center gap-1">
              <Check :size="12" class="text-[var(--success)]" aria-hidden="true" />
              已自动保存
            </span>
          </span>
          <span class="inline-flex shrink-0 items-center gap-4">
            <span>Markdown</span>
            <span class="tabular-nums">{{ wordCount }} 字</span>
            <button
              type="button"
              class="rounded-md px-1.5 py-0.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
              :title="editorMode === 'source' ? '切换到所见即所得 (Ctrl+/)' : '切换到源码模式 (Ctrl+/)'"
              @click="editorRef?.toggleMode()"
            >
              {{ editorMode === 'source' ? '源码模式' : '编辑模式' }}
            </button>
          </span>
        </footer>
      </template>

      <div v-else class="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
        <div
          class="grid size-20 place-items-center rounded-full border border-dashed border-[var(--border-strong)] bg-[var(--panel-raised)] text-[var(--text-soft)]"
          aria-hidden="true"
        >
          <NotebookPen :size="30" :stroke-width="1.5" />
        </div>
        <p class="m-0 text-[13.5px] font-semibold text-[var(--text-secondary)]">
          选择或新建一篇笔记
        </p>
        <p class="m-0 max-w-[300px] text-[12px] leading-5 text-[var(--text-muted)]">
          左侧维护笔记本与笔记，右侧使用 Milkdown 所见即所得 Markdown 编辑器；支持标题、列表、表格、图片与自动保存。
        </p>
        <button
          type="button"
          class="mt-1 inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 text-[12.5px] font-medium text-[var(--accent-fg)] transition-[filter] hover:brightness-105"
          @click="createNote()"
        >
          <SquarePen :size="14" aria-hidden="true" />
          新建笔记
        </button>
      </div>
    </section>

    <div
      v-if="plusMenuOpen"
      class="fixed inset-0 z-40"
      aria-hidden="true"
      @click="plusMenuOpen = false"
    />
    <div
      v-if="menu"
      class="fixed inset-0 z-40"
      aria-hidden="true"
      @click="closeMenu"
      @contextmenu.prevent="closeMenu"
    />
    <div
      v-if="menu"
      class="fixed z-50 w-[176px] rounded-xl border border-[var(--border)] bg-[var(--panel-raised)] p-1 shadow-[var(--shadow-overlay)]"
      :style="menuStyle"
      role="menu"
    >
      <template v-if="menu.kind === 'note'">
        <button
          type="button"
          role="menuitem"
          class="flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-left text-[12.5px] text-[var(--text)] transition-colors hover:bg-[var(--fill)]"
          @click="openMoveDialogFromMenu"
        >
          <FolderOpen :size="14" class="text-[#d9a441]" aria-hidden="true" />
          移动到…
        </button>
        <button
          type="button"
          role="menuitem"
          class="flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-left text-[12.5px] text-[var(--danger)] transition-colors hover:bg-[var(--danger-soft)]"
          @click="deleteNoteFromMenu"
        >
          <X :size="14" aria-hidden="true" />
          删除笔记
        </button>
      </template>
      <template v-else-if="menuFolder()">
        <button
          type="button"
          role="menuitem"
          class="flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-left text-[12.5px] text-[var(--text)] transition-colors hover:bg-[var(--fill)]"
          @click="createNoteFromMenu"
        >
          <SquarePen :size="14" aria-hidden="true" />
          在此新建笔记
        </button>
        <button
          type="button"
          role="menuitem"
          class="flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-left text-[12.5px] text-[var(--text)] transition-colors hover:bg-[var(--fill)]"
          @click="startCreateFolder(menuFolder()?.id ?? null)"
        >
          <FolderPlus :size="14" aria-hidden="true" />
          新建子笔记本
        </button>
        <button
          type="button"
          role="menuitem"
          class="flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-left text-[12.5px] text-[var(--text)] transition-colors hover:bg-[var(--fill)]"
          @click="startRenameFromMenu(menuFolder())"
        >
          <FileText :size="14" aria-hidden="true" />
          重命名
        </button>
        <button
          type="button"
          role="menuitem"
          class="flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-left text-[12.5px] text-[var(--danger)] transition-colors hover:bg-[var(--danger-soft)]"
          @click="deleteFolderFromMenu"
        >
          <X :size="14" aria-hidden="true" />
          删除笔记本
        </button>
      </template>
    </div>

    <dialog
      ref="moveDialog"
      class="m-auto w-[min(360px,calc(100vw-2rem))] rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-0 text-[var(--text)] shadow-[var(--shadow-overlay)] backdrop:bg-black/35 backdrop:backdrop-blur-[2px]"
      aria-modal="true"
      aria-labelledby="move-note-title"
      @cancel="onMoveCancel"
      @close="onMoveDialogClose"
    >
      <div class="grid gap-3 p-4">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <h2 id="move-note-title" class="m-0 text-[14px] font-semibold tracking-[-0.01em]">
              移动笔记到目录
            </h2>
            <p class="m-0 mt-1 truncate text-[11.5px] text-[var(--text-muted)]">
              「{{ movingNote ? displayTitle(movingNote) : '' }}」
            </p>
          </div>
          <button
            type="button"
            class="grid size-7 shrink-0 place-items-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
            aria-label="关闭"
            @click="movingNote = null"
          >
            <X :size="15" aria-hidden="true" />
          </button>
        </div>

        <ul class="m-0 flex max-h-[280px] list-none flex-col gap-0.5 overflow-y-auto p-0">
          <li>
            <button
              type="button"
              :class="
                cn(
                  'flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-left text-[12.5px] transition-colors',
                  movingNote?.folderId === null
                    ? 'bg-[var(--fill-strong)] font-medium text-[var(--text)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--fill)] hover:text-[var(--text)]'
                )
              "
              @click="moveTo(null)"
            >
              <FolderOpen :size="14" class="shrink-0 text-[#d9a441]" aria-hidden="true" />
              <span class="min-w-0 flex-1 truncate">未分类（根目录）</span>
              <Check
                v-if="movingNote?.folderId === null"
                :size="13"
                class="shrink-0 text-[var(--accent)]"
                aria-hidden="true"
              />
            </button>
          </li>
          <li v-for="option in moveTargets" :key="option.id">
            <button
              type="button"
              :class="
                cn(
                  'flex h-8 w-full items-center gap-2 rounded-lg pr-2.5 text-left text-[12.5px] transition-colors',
                  movingNote?.folderId === option.id
                    ? 'bg-[var(--fill-strong)] font-medium text-[var(--text)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--fill)] hover:text-[var(--text)]'
                )
              "
              :style="{ paddingLeft: `${10 + option.depth * 14}px` }"
              @click="moveTo(option.id)"
            >
              <Folder :size="14" class="shrink-0 text-[#d9a441]" aria-hidden="true" />
              <span class="min-w-0 flex-1 truncate">{{ option.name }}</span>
              <Check
                v-if="movingNote?.folderId === option.id"
                :size="13"
                class="shrink-0 text-[var(--accent)]"
                aria-hidden="true"
              />
            </button>
          </li>
        </ul>
        <p v-if="moveTargets.length === 0" class="m-0 px-1 text-[11.5px] text-[var(--text-muted)]">
          还没有其他目录，可在左侧通过「新建目录」创建。
        </p>
      </div>
    </dialog>

    <ConfirmDialog
      :open="deletingNote !== null"
      :title="`删除「${deletingNote ? displayTitle(deletingNote) : '笔记'}」`"
      message="笔记将移入回收站，可在回收站中恢复或彻底删除。"
      confirm-label="移到回收站"
      @confirm="confirmDeleteNote"
      @cancel="deletingNote = null"
    />
    <ConfirmDialog
      :open="permanentlyDeletingNote !== null"
      :title="`彻底删除「${permanentlyDeletingNote ? displayTitle(permanentlyDeletingNote) : '笔记'}」`"
      message="彻底删除后无法恢复，这篇笔记将从回收站中永久移除。"
      confirm-label="彻底删除"
      @confirm="confirmPurgeNote"
      @cancel="permanentlyDeletingNote = null"
    />
    <ConfirmDialog
      :open="emptyingTrash"
      title="清空回收站"
      message="回收站中的笔记将被永久删除且无法恢复。"
      confirm-label="清空回收站"
      @confirm="confirmEmptyTrash"
      @cancel="emptyingTrash = false"
    />
    <ConfirmDialog
      :open="deletingFolder !== null"
      :title="`删除目录「${deletingFolder?.name ?? ''}」`"
      message="目录中的笔记与子目录会移到上一级目录，不会删除任何笔记内容。"
      confirm-label="删除"
      @confirm="confirmDeleteFolder"
      @cancel="deletingFolder = null"
    />
  </div>
</template>

<style scoped>
.tree-guides {
  pointer-events: none;
  position: absolute;
  inset: 0;
}
.tree-guide-v {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 1px;
  background: color-mix(in srgb, var(--border-strong) 70%, transparent);
}
.tree-guide-h {
  position: absolute;
  top: 50%;
  height: 1px;
  width: 8px;
  background: color-mix(in srgb, var(--border-strong) 70%, transparent);
}
</style>