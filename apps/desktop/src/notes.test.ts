import { describe, expect, it } from 'vitest'
import { MemoryBridge, type DesktopBridge } from './api'
import {
  attachmentErrorMessage,
  canPreviewAttachment,
  createNoteStore,
  filterNotesLocally,
  folderPath,
  isPdfAttachment,
  isTextAttachment,
  notesForTask,
  notesInFolder,
  pushPreviewOrder,
  retryAfterSeconds
} from './notes'

function createStore() {
  const bridge = new MemoryBridge()
  const store = createNoteStore(bridge, {
    baseUrl: () => 'http://127.0.0.1:5080'
  })
  return { bridge, store }
}

describe('note store', () => {
  it('creates notes and lists them newest first', async () => {
    const { store } = createStore()
    const first = await store.create('Meeting', '- agenda')
    expect(first?.title).toBe('Meeting')
    const second = await store.create('', 'quick thought')
    expect(second?.content).toBe('quick thought')
    await store.refresh()
    expect(store.notes.value).toHaveLength(2)
    expect(store.notes.value.map((note) => note.id)).toContain(first!.id)
  })

  it('rejects empty notes but still saves local notes without a session token', async () => {
    const { store } = createStore()
    expect(await store.create('   ', '   ')).toBeNull()
    expect(store.error.value).toBe('INVALID_NOTE')

    const signedOut = createStore()
    const local = await signedOut.store.create('Note', 'body')
    expect(local?.title).toBe('Note')
    expect(local?.version).toBe(1)
    expect(signedOut.store.error.value).toBeNull()
  })

  it('creates, renames and deletes nested directories while moving notes up', async () => {
    const { store } = createStore()
    await store.refreshAll()
    const root = await store.createFolder(' 资料 ', null)
    expect(root?.name).toBe('资料')
    expect(root?.parentId).toBeNull()
    const child = await store.createFolder('项目', root!.id)
    expect(child?.parentId).toBe(root!.id)
    expect(await store.createFolder('   ', null)).toBeNull()
    expect(store.error.value).toBe('INVALID_NOTE_FOLDER')
    expect(await store.createFolder('孤儿', 'missing')).toBeNull()
    expect(store.error.value).toBe('INVALID_NOTE_FOLDER')

    const note = await store.create('设计', '正文', null, child!.id)
    expect(note?.folderId).toBe(child!.id)
    expect(await store.create('错误目录', 'x', null, 'missing')).toBeNull()
    expect(store.error.value).toBe('INVALID_NOTE_FOLDER')

    const beforeVersion = store.notes.value.find((item) => item.id === note!.id)?.version
    expect(await store.moveNote(note!.id, root!.id)).toBe(true)
    const moved = store.notes.value.find((item) => item.id === note!.id)
    expect(moved?.folderId).toBe(root!.id)
    expect(moved?.version).toBe(beforeVersion)
    expect(await store.moveNote(note!.id, 'missing')).toBe(false)
    expect(store.error.value).toBe('NOTE_FOLDER_NOT_FOUND')

    expect(await store.renameFolder(root!.id, '知识库')).toBe(true)
    expect(store.folders.value.find((item) => item.id === root!.id)?.name).toBe('知识库')
    expect(await store.renameFolder(root!.id, '  ')).toBe(false)
    expect(store.error.value).toBe('INVALID_NOTE_FOLDER')

    expect(await store.deleteFolder(root!.id)).toBe(true)
    expect(store.folders.value.some((item) => item.id === root!.id)).toBe(false)
    expect(store.folders.value.find((item) => item.id === child!.id)?.parentId).toBeNull()
    expect(store.notes.value.find((item) => item.id === note!.id)?.folderId).toBeNull()
    expect(await store.deleteFolder('missing')).toBe(false)
    expect(store.error.value).toBe('NOTE_FOLDER_NOT_FOUND')
  })

  it('computes folder paths and filters notes locally', () => {
    const folders = [
      { id: 'a', name: '资料', parentId: null, sortOrder: 1, createdAt: '', updatedAt: '' },
      { id: 'b', name: '项目', parentId: 'a', sortOrder: 2, createdAt: '', updatedAt: '' }
    ]
    expect(folderPath(folders, 'b').map((folder) => folder.name)).toEqual(['资料', '项目'])
    expect(folderPath(folders, null)).toEqual([])
    expect(folderPath(folders, 'missing')).toEqual([])
    const notes = [
      { id: 'n1', title: 'Alpha', content: '正文', taskId: null, version: 1, createdAt: '', updatedAt: '', folderId: 'b' },
      { id: 'n2', title: 'Beta', content: 'ALPHA note', taskId: null, version: 1, createdAt: '', updatedAt: '', folderId: null }
    ]
    expect(filterNotesLocally(notes, ' alpha ').map((note) => note.id)).toEqual(['n1', 'n2'])
    expect(filterNotesLocally(notes, '').map((note) => note.id)).toEqual(['n1', 'n2'])
    expect(notesInFolder(notes, 'b').map((note) => note.id)).toEqual(['n1'])
    expect(notesInFolder(notes, null).map((note) => note.id)).toEqual(['n2'])
  })

  it('links a note to a task on create', async () => {
    const { store } = createStore()
    const note = await store.create('Task context', 'details', 'task-1')
    expect(note?.taskId).toBe('task-1')
    await store.refresh()
    expect(store.notes.value[0]?.taskId).toBe('task-1')
  })

  it('filters by query on refresh', async () => {
    const { store } = createStore()
    await store.create('Meeting', 'agenda for Monday')
    await store.create('Shopping', 'milk and eggs')
    store.query.value = 'monday'
    await store.refresh()
    expect(store.notes.value).toHaveLength(1)
    expect(store.notes.value[0]?.title).toBe('Meeting')
    store.query.value = ''
    await store.refresh()
    expect(store.notes.value).toHaveLength(2)
  })

  it('updates title and content with the current version and deletes by version', async () => {
    const { store } = createStore()
    const note = await store.create('Draft', 'v1')
    expect(await store.update(note!.id, note!.version, { title: 'Final', content: 'v2 content' })).toBe(true)
    expect(store.notes.value[0]?.title).toBe('Final')
    expect(store.notes.value[0]?.content).toBe('v2 content')
    expect(store.notes.value[0]?.version).toBe(2)
    expect(await store.update(note!.id, 2, { title: '   ', content: '' })).toBe(false)
    expect(store.error.value).toBe('INVALID_NOTE')

    expect(await store.remove(store.notes.value[0]!)).toBe(true)
    expect(store.notes.value).toHaveLength(0)
  })

  it('maps version conflicts and invalid updates', async () => {
    const { store } = createStore()
    const note = await store.create('Draft', 'v1')
    await store.update(note!.id, note!.version, { content: 'v2' })
    expect(await store.update(note!.id, note!.version, { content: 'stale' })).toBe(false)
    expect(store.error.value).toBe('VERSION_CONFLICT')

    const bridge = new MemoryBridge()
    const created = await bridge.noteCreate('', { content: 'x' })
    const failing: DesktopBridge = new Proxy(bridge, {
      get(target, property, receiver) {
        if (property === 'noteDelete') {
          return async () => {
            throw new Error('409:VERSION_CONFLICT')
          }
        }
        return Reflect.get(target, property, receiver)
      }
    })
    const failingStore = createNoteStore(failing, { baseUrl: () => '' })
    await failingStore.refresh()
    expect(await failingStore.remove(created)).toBe(false)
    expect(failingStore.error.value).toBe('VERSION_CONFLICT')
  })
})

describe('note trash', () => {
  it('moves deleted notes to trash and restores or purges them', async () => {
    const { store } = createStore()
    const kept = await store.create('Keep', 'still active')
    const doomed = await store.create('Trash me', 'deleted body')
    expect(await store.remove(doomed!)).toBe(true)
    expect(store.notes.value.map((note) => note.id)).toEqual([kept!.id])
    const trashed = store.trash.value.find((note) => note.id === doomed!.id)
    expect(trashed).toBeTruthy()
    expect(trashed?.deletedAt).toBeTruthy()
    expect(trashed?.version).toBe(2)

    const restored = await store.restore(doomed!.id)
    expect(restored?.id).toBe(doomed!.id)
    expect(restored?.deletedAt).toBeNull()
    expect(restored?.version).toBe(3)
    expect(store.trash.value).toHaveLength(0)
    expect(store.notes.value.some((note) => note.id === doomed!.id)).toBe(true)

    const current = store.notes.value.find((note) => note.id === doomed!.id)!
    expect(await store.remove(current)).toBe(true)
    const trashedAgain = store.trash.value.find((note) => note.id === doomed!.id)!
    expect(await store.purge(trashedAgain.id)).toBe(true)
    expect(store.trash.value.some((note) => note.id === doomed!.id)).toBe(false)
    expect(await store.restore(doomed!.id)).toBeNull()
    expect(store.error.value).toBe('NOTE_NOT_FOUND')

    const third = await store.create('Third', 'to empty')
    expect(await store.remove(third!)).toBe(true)
    expect(store.trash.value).toHaveLength(1)
    expect(await store.emptyTrash()).toBe(true)
    expect(store.trash.value).toHaveLength(0)
  })

  it('loads trash during refresh and migrates folder assignments', async () => {
    const { store } = createStore()
    const root = await store.createFolder('资料', null)
    const note = await store.create('Filed', 'body', null, root!.id)
    expect(await store.remove(note!)).toBe(true)
    await store.refreshAll()
    expect(store.trash.value.find((item) => item.id === note!.id)?.folderId).toBe(root!.id)
    expect(await store.deleteFolder(root!.id)).toBe(true)
    expect(store.trash.value.find((item) => item.id === note!.id)?.folderId).toBeNull()
    const restored = await store.restore(note!.id)
    expect(restored?.folderId).toBeNull()
  })
})

describe('notes for task', () => {
  it('filters notes by task id', () => {
    const notes = [
      { id: 'n1', title: 'A', content: 'a', taskId: 'task-1', version: 1, createdAt: '', updatedAt: '', folderId: null },
      { id: 'n2', title: 'B', content: 'b', taskId: null, version: 1, createdAt: '', updatedAt: '', folderId: null },
      { id: 'n3', title: 'C', content: 'c', taskId: 'task-1', version: 1, createdAt: '', updatedAt: '', folderId: null }
    ]
    expect(notesForTask(notes, 'task-1').map((note) => note.id)).toEqual(['n1', 'n3'])
    expect(notesForTask(notes, 'missing')).toEqual([])
  })
})

describe('note attachments bridge', () => {
  it('lists, uploads, downloads and deletes attachments', async () => {
    const { bridge } = createStore()
    const attachment = await bridge.noteAttachmentUpload('', 'note-1', '/tmp/report.pdf')
    expect(attachment.contentType).toBe('application/pdf')
    expect(attachment.noteId).toBe('note-1')
    expect(await bridge.noteAttachmentList('', 'note-1')).toHaveLength(1)
    expect(await bridge.noteAttachmentDownload('', 'note-1', attachment.id)).toBe(
      'downloads/' + attachment.id
    )
    await bridge.noteAttachmentDelete('', 'note-1', attachment.id)
    expect(await bridge.noteAttachmentList('', 'note-1')).toEqual([])
    await expect(
      bridge.noteAttachmentUpload('', 'note-1', '/tmp/bad.exe')
    ).rejects.toThrow('UNSUPPORTED_ATTACHMENT_TYPE')
  })
})

describe('note attachment store', () => {
  it('picks, uploads, downloads and deletes through the store', async () => {
    const { store } = createStore()
    expect(await store.pickAttachment()).toBe('/tmp/note.txt')
    expect(await store.uploadAttachment('note-1', '/tmp/report.pdf')).toBe(true)
    await store.loadAttachments('note-1')
    const items = store.attachments.value['note-1'] ?? []
    expect(items).toHaveLength(1)
    expect(items[0]?.contentType).toBe('application/pdf')
    expect(await store.downloadAttachment('note-1', items[0]!.id)).toBe('downloads/' + items[0]!.id)
    expect(await store.deleteAttachment('note-1', items[0]!.id)).toBe(true)
    expect(store.attachments.value['note-1']).toEqual([])
  })
})

describe('preview cache order', () => {
  it('keeps the newest ids within the limit', () => {
    const first = pushPreviewOrder(['a', 'b'], 'c', 3)
    expect(first.order).toEqual(['a', 'b', 'c'])
    expect(first.evicted).toBeNull()
    const moved = pushPreviewOrder(['a', 'b', 'c'], 'a', 3)
    expect(moved.order).toEqual(['b', 'c', 'a'])
    const evicted = pushPreviewOrder(['a', 'b', 'c'], 'd', 3)
    expect(evicted.order).toEqual(['b', 'c', 'd'])
    expect(evicted.evicted).toBe('a')
  })
})

describe('attachment retry countdown', () => {
  it('parses rate-limit seconds with a safe fallback', () => {
    expect(retryAfterSeconds('ATTACHMENT_RATE_LIMITED:42')).toBe(42)
    expect(retryAfterSeconds('ATTACHMENT_RATE_LIMITED')).toBe(60)
    expect(retryAfterSeconds('ATTACHMENT_RATE_LIMITED:0')).toBe(60)
    expect(retryAfterSeconds('SOMETHING_ELSE:10')).toBe(0)
    expect(retryAfterSeconds(null)).toBe(0)
  })
})

describe('attachment preview support', () => {
  it('only previews supported image types', () => {
    expect(canPreviewAttachment('image/png')).toBe(true)
    expect(canPreviewAttachment('image/jpeg')).toBe(true)
    expect(canPreviewAttachment('application/pdf')).toBe(true)
    expect(isPdfAttachment('application/pdf')).toBe(true)
    expect(isPdfAttachment('image/png')).toBe(false)
    expect(canPreviewAttachment('text/plain')).toBe(true)
    expect(canPreviewAttachment('text/markdown')).toBe(true)
    expect(isTextAttachment('text/plain')).toBe(true)
    expect(isTextAttachment('image/png')).toBe(false)
  })
})

describe('attachment error messages', () => {
  it('formats rate limits with retry seconds and other codes', () => {
    expect(attachmentErrorMessage('ATTACHMENT_RATE_LIMITED:42')).toBe('上传过于频繁，请 42 秒后重试')
    expect(attachmentErrorMessage('ATTACHMENT_RATE_LIMITED')).toBe('上传过于频繁，请稍后重试')
    expect(attachmentErrorMessage('UNSUPPORTED_ATTACHMENT_TYPE')).toBe('不支持该文件类型')
    expect(attachmentErrorMessage('ATTACHMENT_CONTENT_MISMATCH')).toBe('文件内容与类型不符，已阻止预览')
    expect(attachmentErrorMessage(null)).toBe('')
    expect(attachmentErrorMessage('SOMETHING_ELSE')).toBe('附件操作失败（SOMETHING_ELSE）')
  })
})
