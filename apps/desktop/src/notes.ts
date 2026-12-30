import { ref, type Ref } from 'vue'
import type { DesktopBridge, Note, NoteAttachment, NoteFolder } from './api'

export function canPreviewAttachment(contentType: string): boolean {
  return contentType === 'image/png' ||
    contentType === 'image/jpeg' ||
    contentType === 'text/plain' ||
    contentType === 'text/markdown' ||
    contentType === 'application/pdf'
}

export function isPdfAttachment(contentType: string): boolean {
  return contentType === 'application/pdf'
}

export function isTextAttachment(contentType: string): boolean {
  return contentType === 'text/plain' || contentType === 'text/markdown'
}

export function pushPreviewOrder(
  order: string[],
  id: string,
  limit = 20
): { order: string[]; evicted: string | null } {
  const next = order.filter((value) => value !== id)
  next.push(id)
  let evicted: string | null = null
  while (next.length > limit) evicted = next.shift() ?? evicted
  return { order: next, evicted }
}

export function retryAfterSeconds(code: string | null): number {
  if (!code) return 0
  const [base, seconds] = code.split(':')
  if (base !== 'ATTACHMENT_RATE_LIMITED') return 0
  const parsed = Number(seconds)
  return Number.isFinite(parsed) && parsed > 0 ? Math.min(Math.ceil(parsed), 3600) : 60
}

export function attachmentErrorMessage(code: string | null): string {
  if (!code) return ''
  const [base, seconds] = code.split(':')
  switch (base) {
    case 'ATTACHMENT_RATE_LIMITED':
      return seconds ? `上传过于频繁，请 ${seconds} 秒后重试` : '上传过于频繁，请稍后重试'
    case 'UNSUPPORTED_ATTACHMENT_TYPE':
      return '不支持该文件类型'
    case 'ATTACHMENT_TOO_LARGE':
      return '文件超过大小限制'
    case 'ATTACHMENT_EMPTY':
      return '文件为空'
    case 'ATTACHMENT_NOTE_QUOTA':
      return '该笔记附件数量已达上限'
    case 'ATTACHMENT_OWNER_QUOTA':
      return '附件总容量已达上限'
    case 'ATTACHMENT_CONTENT_MISMATCH':
      return '文件内容与类型不符，已阻止预览'
    case 'NOTE_NOT_FOUND':
      return '笔记尚未同步到服务端，请先同步'
    default:
      return `附件操作失败（${code}）`
  }
}

export function notesForTask(notes: Note[], taskId: string): Note[] {
  return notes.filter((note) => note.taskId === taskId)
}

export function folderPath(
  folders: readonly NoteFolder[],
  folderId: string | null
): NoteFolder[] {
  if (folderId === null) return []
  const byId = new Map(folders.map((folder) => [folder.id, folder]))
  const path: NoteFolder[] = []
  const seen = new Set<string>()
  let current: NoteFolder | undefined = byId.get(folderId)
  while (current && !seen.has(current.id)) {
    seen.add(current.id)
    path.unshift(current)
    current = current.parentId ? byId.get(current.parentId) : undefined
  }
  return path
}

export function notesInFolder(notes: readonly Note[], folderId: string | null): Note[] {
  return notes.filter((note) => (note.folderId ?? null) === folderId)
}

export function filterNotesLocally(
  notes: readonly Note[],
  query: string
): Note[] {
  const needle = query.trim().toLowerCase()
  if (needle === '') return [...notes]
  return notes.filter(
    (note) =>
      note.title.toLowerCase().includes(needle) || note.content.toLowerCase().includes(needle)
  )
}

export interface NoteStoreOptions {
  baseUrl: () => string
}

export interface NoteStore {
  notes: Ref<Note[]>
  folders: Ref<NoteFolder[]>
  trash: Ref<Note[]>
  query: Ref<string>
  loading: Ref<boolean>
  error: Ref<string | null>
  refresh: () => Promise<void>
  refreshFolders: () => Promise<void>
  refreshAll: () => Promise<void>
  create: (
    title: string,
    content: string,
    taskId?: string | null,
    folderId?: string | null
  ) => Promise<Note | null>
  update: (
    noteId: string,
    expectedVersion: number,
    patch: { title?: string; content?: string }
  ) => Promise<boolean>
  remove: (note: Note) => Promise<boolean>
  refreshTrash: () => Promise<void>
  restore: (noteId: string) => Promise<Note | null>
  purge: (noteId: string) => Promise<boolean>
  emptyTrash: () => Promise<boolean>
  createFolder: (name: string, parentId: string | null) => Promise<NoteFolder | null>
  renameFolder: (id: string, name: string) => Promise<boolean>
  deleteFolder: (id: string) => Promise<boolean>
  moveNote: (noteId: string, folderId: string | null) => Promise<boolean>
  attachments: Ref<Record<string, NoteAttachment[]>>
  attachmentError: Ref<string | null>
  loadAttachments: (noteId: string) => Promise<void>
  pickAttachment: () => Promise<string | null>
  uploadAttachment: (noteId: string, path: string) => Promise<boolean>
  downloadAttachment: (noteId: string, attachmentId: string) => Promise<string | null>
  deleteAttachment: (noteId: string, attachmentId: string) => Promise<boolean>
}

function errorCode(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  if (message.startsWith('conflict:')) return 'VERSION_CONFLICT'
  if (message.startsWith('validation:')) return 'INVALID_NOTE'
  const separator = message.indexOf(':')
  return separator >= 0 ? message.slice(separator + 1) : 'NOTE_FAILED'
}

function validFolderName(name: string): boolean {
  const length = Array.from(name.trim()).length
  return length >= 1 && length <= 60
}

export function createNoteStore(bridge: DesktopBridge, options: NoteStoreOptions): NoteStore {
  const notes = ref<Note[]>([])
  const folders = ref<NoteFolder[]>([])
  const trash = ref<Note[]>([])
  const query = ref('')
  const loading = ref(false)
  const error = ref<string | null>(null)
  const attachments = ref<Record<string, NoteAttachment[]>>({})
  const attachmentError = ref<string | null>(null)
  const newFolderId = (): string => crypto.randomUUID()

  async function refresh(): Promise<void> {
    loading.value = true
    error.value = null
    try {
      notes.value = await bridge.noteList(options.baseUrl(), { query: query.value })
    } catch (failure) {
      error.value = errorCode(failure)
    } finally {
      loading.value = false
    }
  }

  async function refreshFolders(): Promise<void> {
    try {
      folders.value = await bridge.listNoteFolders()
    } catch (failure) {
      error.value = errorCode(failure)
    }
  }

  async function refreshTrash(): Promise<void> {
    try {
      trash.value = await bridge.noteTrash()
    } catch (failure) {
      error.value = errorCode(failure)
    }
  }

  async function refreshAll(): Promise<void> {
    loading.value = true
    error.value = null
    try {
      const [noteRows, folderRows, trashRows] = await Promise.all([
        bridge.noteList(options.baseUrl(), { query: query.value }),
        bridge.listNoteFolders(),
        bridge.noteTrash()
      ])
      notes.value = noteRows
      folders.value = folderRows
      trash.value = trashRows
    } catch (failure) {
      error.value = errorCode(failure)
    } finally {
      loading.value = false
    }
  }

  async function create(
    title: string,
    content: string,
    taskId: string | null = null,
    folderId: string | null = null
  ): Promise<Note | null> {
    const trimmedTitle = title.trim()
    if (trimmedTitle.length > 200 || content.length > 20000 ||
        (trimmedTitle.length === 0 && content.trim().length === 0)) {
      error.value = 'INVALID_NOTE'
      return null
    }
    if (folderId !== null && !folders.value.some((folder) => folder.id === folderId)) {
      error.value = 'INVALID_NOTE_FOLDER'
      return null
    }
    loading.value = true
    error.value = null
    try {
      const note = await bridge.noteCreate(options.baseUrl(), {
        title: trimmedTitle,
        content,
        taskId,
        folderId
      })
      notes.value = [note, ...notes.value.filter((existing) => existing.id !== note.id)]
      return note
    } catch (failure) {
      error.value = errorCode(failure)
      return null
    } finally {
      loading.value = false
    }
  }

  async function update(
    noteId: string,
    expectedVersion: number,
    patch: { title?: string; content?: string }
  ): Promise<boolean> {
    const note = notes.value.find((candidate) => candidate.id === noteId)
    const title = patch.title === undefined ? note?.title ?? '' : patch.title.trim()
    const content = patch.content === undefined ? note?.content ?? '' : patch.content
    if (title.length > 200 || content.length > 20000 ||
        (title.length === 0 && content.trim().length === 0)) {
      error.value = 'INVALID_NOTE'
      return false
    }
    loading.value = true
    error.value = null
    try {
      const updated = await bridge.noteUpdate(
        options.baseUrl(),
        noteId,
        expectedVersion,
        { title, content }
      )
      notes.value = notes.value.map((candidate) => (candidate.id === noteId ? updated : candidate))
      return true
    } catch (failure) {
      error.value = errorCode(failure)
      return false
    } finally {
      loading.value = false
    }
  }

  async function remove(note: Note): Promise<boolean> {
    loading.value = true
    error.value = null
    try {
      await bridge.noteDelete(options.baseUrl(), note.id, note.version)
      notes.value = notes.value.filter((candidate) => candidate.id !== note.id)
      const trashRows = await bridge.noteTrash().catch(() => null)
      if (trashRows) {
        trash.value = trashRows
      } else {
        trash.value = [
          {
            ...note,
            version: note.version + 1,
            deletedAt: new Date().toISOString()
          },
          ...trash.value.filter((candidate) => candidate.id !== note.id)
        ]
      }
      return true
    } catch (failure) {
      error.value = errorCode(failure)
      return false
    } finally {
      loading.value = false
    }
  }

  async function restore(noteId: string): Promise<Note | null> {
    error.value = null
    try {
      const restored = await bridge.noteRestore(noteId)
      trash.value = trash.value.filter((candidate) => candidate.id !== noteId)
      notes.value = [restored, ...notes.value.filter((candidate) => candidate.id !== noteId)]
      return restored
    } catch (failure) {
      error.value = errorCode(failure)
      return null
    }
  }

  async function purge(noteId: string): Promise<boolean> {
    const target = trash.value.find((candidate) => candidate.id === noteId)
    if (!target) {
      error.value = 'NOTE_NOT_FOUND'
      return false
    }
    error.value = null
    try {
      await bridge.notePurge(noteId, target.version)
      trash.value = trash.value.filter((candidate) => candidate.id !== noteId)
      return true
    } catch (failure) {
      error.value = errorCode(failure)
      return false
    }
  }

  async function emptyTrash(): Promise<boolean> {
    error.value = null
    try {
      await bridge.noteEmptyTrash()
      trash.value = []
      return true
    } catch (failure) {
      error.value = errorCode(failure)
      return false
    }
  }

  async function createFolder(name: string, parentId: string | null): Promise<NoteFolder | null> {
    const trimmed = name.trim()
    if (!validFolderName(trimmed)) {
      error.value = 'INVALID_NOTE_FOLDER'
      return null
    }
    if (parentId !== null && !folders.value.some((folder) => folder.id === parentId)) {
      error.value = 'INVALID_NOTE_FOLDER'
      return null
    }
    error.value = null
    try {
      const folder = await bridge.createNoteFolder({
        id: newFolderId(),
        name: trimmed,
        parentId
      })
      folders.value = [...folders.value.filter((entry) => entry.id !== folder.id), folder]
      return folder
    } catch (failure) {
      error.value = errorCode(failure)
      return null
    }
  }

  async function renameFolder(id: string, name: string): Promise<boolean> {
    const trimmed = name.trim()
    if (!validFolderName(trimmed)) {
      error.value = 'INVALID_NOTE_FOLDER'
      return false
    }
    error.value = null
    try {
      const updated = await bridge.renameNoteFolder(id, trimmed)
      folders.value = folders.value.map((folder) => (folder.id === id ? updated : folder))
      return true
    } catch (failure) {
      error.value = errorCode(failure)
      return false
    }
  }

  async function deleteFolder(id: string): Promise<boolean> {
    const folder = folders.value.find((candidate) => candidate.id === id)
    if (!folder) {
      error.value = 'NOTE_FOLDER_NOT_FOUND'
      return false
    }
    error.value = null
    try {
      await bridge.deleteNoteFolder(id)
      const parentId = folder.parentId
      folders.value = folders.value
        .filter((candidate) => candidate.id !== id)
        .map((candidate) =>
          candidate.parentId === id ? { ...candidate, parentId } : candidate
        )
      notes.value = notes.value.map((note) =>
        note.folderId === id ? { ...note, folderId: parentId } : note
      )
      trash.value = trash.value.map((note) =>
        note.folderId === id ? { ...note, folderId: parentId } : note
      )
      return true
    } catch (failure) {
      error.value = errorCode(failure)
      return false
    }
  }

  async function moveNote(noteId: string, folderId: string | null): Promise<boolean> {
    if (folderId !== null && !folders.value.some((folder) => folder.id === folderId)) {
      error.value = 'NOTE_FOLDER_NOT_FOUND'
      return false
    }
    error.value = null
    const before = notes.value.map((note) => note.folderId)
    notes.value = notes.value.map((note) =>
      note.id === noteId ? { ...note, folderId } : note
    )
    try {
      await bridge.moveNoteToFolder(noteId, folderId)
      return true
    } catch (failure) {
      notes.value = notes.value.map((note, index) => ({
        ...note,
        folderId: before[index] ?? null
      }))
      error.value = errorCode(failure)
      return false
    }
  }

  async function loadAttachments(noteId: string): Promise<void> {
    attachmentError.value = null
    try {
      const items = await bridge.noteAttachmentList(options.baseUrl(), noteId)
      attachments.value = { ...attachments.value, [noteId]: items }
    } catch (failure) {
      attachmentError.value = errorCode(failure)
    }
  }

  async function pickAttachment(): Promise<string | null> {
    try {
      return await bridge.pickNoteAttachment()
    } catch (failure) {
      attachmentError.value = errorCode(failure)
      return null
    }
  }

  async function uploadAttachment(noteId: string, path: string): Promise<boolean> {
    attachmentError.value = null
    try {
      const created = await bridge.noteAttachmentUpload(
        options.baseUrl(),
        noteId,
        path
      )
      attachments.value = {
        ...attachments.value,
        [noteId]: [...(attachments.value[noteId] ?? []), created]
      }
      return true
    } catch (failure) {
      attachmentError.value = errorCode(failure)
      return false
    }
  }

  async function downloadAttachment(noteId: string, attachmentId: string): Promise<string | null> {
    attachmentError.value = null
    try {
      return await bridge.noteAttachmentDownload(
        options.baseUrl(),
        noteId,
        attachmentId
      )
    } catch (failure) {
      attachmentError.value = errorCode(failure)
      return null
    }
  }

  async function deleteAttachment(noteId: string, attachmentId: string): Promise<boolean> {
    attachmentError.value = null
    try {
      await bridge.noteAttachmentDelete(options.baseUrl(), noteId, attachmentId)
      attachments.value = {
        ...attachments.value,
        [noteId]: (attachments.value[noteId] ?? []).filter((item) => item.id !== attachmentId)
      }
      return true
    } catch (failure) {
      attachmentError.value = errorCode(failure)
      return false
    }
  }

  return {
    notes,
    folders,
    trash,
    query,
    loading,
    error,
    refresh,
    refreshFolders,
    refreshTrash,
    refreshAll,
    create,
    update,
    remove,
    restore,
    purge,
    emptyTrash,
    createFolder,
    renameFolder,
    deleteFolder,
    moveNote,
    attachments,
    attachmentError,
    loadAttachments,
    pickAttachment,
    uploadAttachment,
    downloadAttachment,
    deleteAttachment
  }
}