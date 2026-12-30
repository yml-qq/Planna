import { describe, expect, it, vi } from 'vitest'
import { MemoryBridge, type DesktopBridge, type Task } from './api'
import { createTaskStore } from './tasks'

function fixedIds(...ids: string[]): () => string {
  let index = 0
  return () => {
    const id = ids[index]
    index += 1
    if (!id) throw new Error('test ran out of ids')
    return id
  }
}

describe('MemoryBridge', () => {
  it('lists tasks of a single list sorted by title', async () => {
    const bridge = new MemoryBridge()
    await bridge.createTask({ id: 'a', listId: 'inbox', title: 'Zeta' })
    await bridge.createTask({ id: 'b', listId: 'inbox', title: 'Alpha' })
    await bridge.createTask({ id: 'c', listId: 'other', title: 'Hidden' })
    const tasks = await bridge.listTasks('inbox')
    expect(tasks.map((task) => task.title)).toEqual(['Alpha', 'Zeta'])
  })

  it('is idempotent for the same local id and rejects invalid titles', async () => {
    const bridge = new MemoryBridge()
    const first = await bridge.createTask({ id: 'a', listId: 'inbox', title: 'Task' })
    const replay = await bridge.createTask({ id: 'a', listId: 'inbox', title: 'Changed' })
    expect(replay).toEqual(first)
    await expect(bridge.createTask({ id: 'b', listId: 'inbox', title: '   ' })).rejects.toThrow(
      'INVALID_TITLE'
    )
  })

  it('deletes tasks and rejects stale versions', async () => {
    const bridge = new MemoryBridge()
    await bridge.createTask({ id: 'a', listId: 'inbox', title: 'Task' })
    await expect(bridge.deleteTask('a', 2)).rejects.toThrow('VERSION_CONFLICT')
    await bridge.deleteTask('a', 1)
    expect(await bridge.listAllTasks()).toEqual([])
    await expect(bridge.deleteTask('a', 1)).rejects.toThrow('NOT_FOUND')
  })
})

describe('task store', () => {
  it('refreshes from the bridge and prepends new tasks', async () => {
    const bridge = new MemoryBridge()
    await bridge.createTask({ id: 'existing', listId: 'inbox', title: 'Existing' })
    const store = createTaskStore(bridge, 'inbox', fixedIds('new'))
    await store.refresh()
    expect(store.tasks.value.map((task) => task.id)).toEqual(['existing'])

    const created = await store.add('  New task  ')
    expect(created?.title).toBe('New task')
    expect(store.tasks.value.map((task) => task.id)).toEqual(['new', 'existing'])
    expect(store.error.value).toBeNull()
    expect(store.loading.value).toBe(false)
  })

  it('rejects blank and oversized titles without calling the bridge', async () => {
    const bridge = new MemoryBridge()
    const createTask = vi.spyOn(bridge, 'createTask')
    const store = createTaskStore(bridge, 'inbox')
    expect(await store.add('   ')).toBeNull()
    expect(store.error.value).toBe('INVALID_TITLE')
    expect(await store.add('a'.repeat(501))).toBeNull()
    expect(createTask).not.toHaveBeenCalled()
  })

  it('reports save and load failures without corrupting the list', async () => {
    const failing: DesktopBridge = {
      listTasks: async () => {
        throw new Error('offline')
      },
      listAllTasks: async () => {
        throw new Error('offline')
      },
      createProjectList: async () => {
        throw new Error('offline')
      },
      updateProjectList: async () => {
        throw new Error('offline')
      },
      deleteProjectList: async () => {
        throw new Error('offline')
      },
      listTaskLists: async () => {
        throw new Error('offline')
      },
      updateTaskStatus: async () => {
        throw new Error('offline')
      },
      updateTask: async () => {
        throw new Error('offline')
      },
      deleteTask: async () => {
        throw new Error('offline')
      },
      createTask: async () => {
        throw new Error('offline')
      },
      listSteps: async () => [],
      createStep: async () => {
        throw new Error('offline')
      },
      updateStep: async () => {
        throw new Error('offline')
      },
      deleteStep: async () => {
        throw new Error('offline')
      },
      listTags: async () => [],
      createTag: async () => {
        throw new Error('offline')
      },
      listTaskTags: async () => [],
      setTaskTags: async () => {
        throw new Error('offline')
      },
      requestRegisterCode: async () => {
        throw new Error('offline')
      },
      registerAccount: async () => {
        throw new Error('offline')
      },
      requestPasswordResetCode: async () => {
        throw new Error('offline')
      },
      resetPassword: async () => {
        throw new Error('offline')
      },
      changePassword: async () => {
        throw new Error('offline')
      },
      requestEmailChangeCode: async () => {
        throw new Error('offline')
      },
      changeEmail: async () => {
        throw new Error('offline')
      },
      requestLoginCode: async () => {
        throw new Error('offline')
      },
      loginWithPassword: async () => {
        throw new Error('offline')
      },
      loginWithCode: async () => {
        throw new Error('offline')
      },
      restoreSession: async () => {
        throw new Error('offline')
      },
      sessionSnapshot: async () => ({ status: 'signed_out', user: null }),
      accountProfile: async () => null,
      listDevices: async () => [],
      revokeDevice: async () => {
        throw new Error('offline')
      },
      signOut: async () => {
        throw new Error('offline')
      },
      runSync: async () => {
        throw new Error('offline')
      },
      listHabits: async () => {
        throw new Error('offline')
      },
      createHabit: async () => {
        throw new Error('offline')
      },
      listHabitLogs: async () => {
        throw new Error('offline')
      },
      upsertHabitLog: async () => {
        throw new Error('offline')
      },
      updateHabit: async () => {
        throw new Error('offline')
      },
      deleteHabit: async () => {
        throw new Error('offline')
      },
      updateHabitLogJournal: async () => {
        throw new Error('offline')
      },
      outboxStatus: async () => ({ pending: 0, failed: 0 }),
      outboxIssues: async () => [],
      discardMutation: async () => false,
      listConflicts: async () => [],
      resolveConflict: async () => false,
      exportConflicts: async () => '{"schema_version":"conflict-ledger-v1","conflicts":[]}' ,
      focusList: async () => [],
      focusStart: async () => {
        throw new Error('offline')
      },
      focusUpdate: async () => {
        throw new Error('offline')
      },
      focusStats: async () => {
        throw new Error('offline')
      },
      focusPage: async () => ({ items: [], nextCursor: null }),
      saveFocusReport: async () => 'downloads/report.csv',
      saveFocusReportAs: async () => 'chosen/report.csv' ,
      goalList: async () => [],
      goalCreate: async () => {
        throw new Error('offline')
      },
      goalUpdate: async () => {
        throw new Error('offline')
      },
      goalAddMilestone: async () => {
        throw new Error('offline')
      },
      goalUpdateMilestone: async () => {
        throw new Error('offline')
      },
      goalBreakdownPreview: async () => {
        throw new Error('offline')
      },
      goalDeleteMilestone: async () => {
        throw new Error('offline')
      },
      goalDelete: async () => {
        throw new Error('offline')
      },
      goalReorderMilestones: async () => {
        throw new Error('offline')
      },
      noteList: async () => [],
      noteCreate: async () => {
        throw new Error('offline')
      },
      noteUpdate: async () => {
        throw new Error('offline')
      },
      noteDelete: async () => {
        throw new Error('offline')
      },
      noteTrash: async () => [],
      noteRestore: async () => {
        throw new Error('offline')
      },
      notePurge: async () => {
        throw new Error('offline')
      },
      noteEmptyTrash: async () => {
        throw new Error('offline')
      },
      listNoteFolders: async () => [],
      createNoteFolder: async () => {
        throw new Error('offline')
      },
      renameNoteFolder: async () => {
        throw new Error('offline')
      },
      deleteNoteFolder: async () => {
        throw new Error('offline')
      },
      moveNoteToFolder: async () => {
        throw new Error('offline')
      },
      noteAttachmentList: async () => [],
      noteAttachmentBytes: async () => [],
      noteAttachmentOpen: async () => 'memory-preview.tmp',
      noteAttachmentUpload: async () => {
        throw new Error('offline')
      },
      noteAttachmentDownload: async () => null,
      noteAttachmentDelete: async () => {
        throw new Error('offline')
      },
      pickNoteAttachment: async () => null,
      workdayDays: async () => [],
      workdayOverrideSet: async () => {
        throw new Error('offline')
      },
      workdayOverrideClear: async () => {
        throw new Error('offline')
      },
      workdayImport: async () => {
        throw new Error('offline')
      }
    }
    const store = createTaskStore(failing, 'inbox')
    await store.refresh()
    expect(store.error.value).toBe('LOAD_FAILED')
    expect(store.tasks.value).toEqual([])
    expect(await store.add('Task')).toBeNull()
    expect(store.error.value).toBe('SAVE_FAILED')
  })

  it('replaces an existing task instead of duplicating it', async () => {
    const bridge = new MemoryBridge()
    const store = createTaskStore(bridge, 'inbox', fixedIds('same', 'same'))
    await store.add('First')
    const replacement: Task = {
      id: 'same',
      listId: 'inbox',
      title: 'First',
      description: '',
      status: 'todo',
      version: 1,
      priority: 0,
      allDay: false,
      timeZone: 'Asia/Shanghai',
      startAt: null,
      dueAt: null,
      dueLocalDate: null,
      reminderAt: null
    }
    store.tasks.value = [replacement]
    await store.add('Second')
    expect(store.tasks.value).toEqual([replacement])
  })

  it('creates tags and assigns them to tasks', async () => {
    const bridge = new MemoryBridge()
    const store = createTaskStore(bridge, 'inbox', fixedIds('task-1', 'tag-1'))
    await store.refresh()
    const task = await store.add('Parent task')
    expect(task).not.toBeNull()
    if (!task) return

    const tag = await store.addTag({
      name: '  Important  ',
      description: '  Needs attention  ',
      color: '#3b82f6'
    })
    expect(tag).toMatchObject({
      id: 'tag-1',
      name: 'Important',
      description: 'Needs attention',
      color: '#3B82F6'
    })
    expect(store.tags.value.map((item) => item.id)).toEqual(['tag-1'])

    expect(await store.setTaskTags(task.id, [tag!.id])).toBe(true)
    expect(store.tagsForTask(task.id).map((item) => item.id)).toEqual(['tag-1'])
    expect(store.taskTagMap.value[task.id]).toEqual(['tag-1'])

    expect(await store.setTaskTags(task.id, [])).toBe(true)
    expect(store.tagsForTask(task.id)).toEqual([])
  })

  it('loads, adds, toggles and deletes subtasks', async () => {
    const bridge = new MemoryBridge()
    const store = createTaskStore(bridge, 'inbox', fixedIds('task-1', 'step-1'))
    const task = await store.add('Parent task')
    expect(task).not.toBeNull()
    if (!task) return

    await store.loadSteps(task.id)
    expect(store.steps.value).toEqual([])

    const step = await store.addStep(task.id, '  First subtask  ')
    expect(step).toMatchObject({ taskId: task.id, title: 'First subtask', isDone: false })
    expect(store.steps.value.map((item) => item.id)).toEqual(['step-1'])

    expect(await store.toggleStep(step!)).toBe(true)
    expect(store.steps.value[0]?.isDone).toBe(true)

    expect(await store.deleteStep(store.steps.value[0]!)).toBe(true)
    expect(store.steps.value).toEqual([])
  })

  it('deletes a task after the version check and reports conflicts', async () => {
    const bridge = new MemoryBridge()
    const store = createTaskStore(bridge, 'inbox', fixedIds('task-1', 'task-2'))
    const task = await store.add('Remove me')
    expect(task).not.toBeNull()
    if (!task) return
    expect(await store.deleteTask({ ...task, version: task.version + 1 })).toBe(false)
    expect(store.error.value).toBe('VERSION_CONFLICT')
    expect(store.tasks.value.map((item) => item.id)).toEqual(['task-1'])

    expect(await store.deleteTask(task)).toBe(true)
    expect(store.tasks.value).toEqual([])
    expect(store.error.value).toBeNull()
  })

  it('saves title and priority against the current version', async () => {
    const bridge = new MemoryBridge()
    const store = createTaskStore(bridge, 'inbox', fixedIds('task-1'))
    const created = await store.add('Write')
    expect(created).not.toBeNull()
    if (!created) return

    expect(
      await store.save(created, {
        title: '  Write report  ',
        description: '  Meeting notes  ',
        priority: 2
      })
    ).toBe(true)
    expect(store.tasks.value[0]).toMatchObject({
      title: 'Write report',
      description: '  Meeting notes  ',
      priority: 2,
      status: 'todo',
      version: 2
    })
    expect(store.error.value).toBeNull()
  })

  it('creates a task with list, all-day date, reminder and priority', async () => {
    const bridge = new MemoryBridge()
    const store = createTaskStore(bridge, 'inbox', fixedIds('task-1'))
    const created = await store.add('Plan the week', {
      priority: 4,
      dueLocalDate: '2026-12-07',
      reminderAt: '2026-12-07T10:30:00.000Z'
    })
    expect(created).toMatchObject({
      listId: 'inbox',
      priority: 4,
      allDay: true,
      dueAt: null,
      dueLocalDate: '2026-12-07',
      reminderAt: '2026-12-07T10:30:00.000Z'
    })
  })

  it('creates a task with a same-day time range', async () => {
    const bridge = new MemoryBridge()
    const store = createTaskStore(bridge, 'inbox', fixedIds('task-1'))
    const created = await store.add('Meeting', {
      startAt: '2026-12-08T01:00:00.000Z',
      dueAt: '2026-12-08T02:30:00.000Z'
    })
    expect(created).toMatchObject({
      allDay: false,
      startAt: '2026-12-08T01:00:00.000Z',
      dueAt: '2026-12-08T02:30:00.000Z',
      dueLocalDate: null
    })
  })

  it('updates a time range without clearing its times', async () => {
    const bridge = new MemoryBridge()
    const store = createTaskStore(bridge, 'inbox', fixedIds('task-1'))
    const created = await store.add('Workshop', {
      startAt: '2026-12-08T01:00:00.000Z',
      dueAt: '2026-12-08T02:30:00.000Z'
    })
    expect(created).not.toBeNull()
    if (!created) return
    expect(
      await store.save(created, {
        allDay: false,
        dueLocalDate: null,
        startAt: '2026-12-08T01:00:00.000Z',
        dueAt: '2026-12-10T03:00:00.000Z'
      })
    ).toBe(true)
    expect(store.tasks.value[0]).toMatchObject({
      allDay: false,
      dueLocalDate: null,
      startAt: '2026-12-08T01:00:00.000Z',
      dueAt: '2026-12-10T03:00:00.000Z',
      version: 2
    })
  })

  it('creates a task with a cross-day time range', async () => {
    const bridge = new MemoryBridge()
    const store = createTaskStore(bridge, 'inbox', fixedIds('task-1'))
    const created = await store.add('Conference', {
      startAt: '2026-12-08T14:00:00.000Z',
      dueAt: '2026-12-10T10:00:00.000Z'
    })
    expect(created).toMatchObject({
      allDay: false,
      startAt: '2026-12-08T14:00:00.000Z',
      dueAt: '2026-12-10T10:00:00.000Z',
      dueLocalDate: null
    })
  })

  it('saves list, date and reminder changes and clears them again', async () => {
    const bridge = new MemoryBridge()
    const store = createTaskStore(bridge, 'inbox', fixedIds('task-1', 'project'))
    await store.refresh()
    const project = await store.addList({ name: '项目' })
    const created = await store.add('Write')
    expect(created).not.toBeNull()
    if (!created) return

    expect(
      await store.save(created, {
        listId: project!.id,
        allDay: true,
        dueLocalDate: '2026-12-08',
        reminderAt: '2026-12-08T09:00:00.000Z'
      })
    ).toBe(true)
    expect(store.tasks.value[0]).toMatchObject({
      listId: project!.id,
      allDay: true,
      dueLocalDate: '2026-12-08',
      reminderAt: '2026-12-08T09:00:00.000Z',
      version: 2
    })

    const updated = store.tasks.value[0]!
    expect(
      await store.save(updated, { allDay: false, dueLocalDate: null, reminderAt: null })
    ).toBe(true)
    expect(store.tasks.value[0]).toMatchObject({
      allDay: false,
      dueLocalDate: null,
      reminderAt: null,
      version: 3
    })
  })

  it('does not call the bridge when the edit matches the task', async () => {
    const bridge = new MemoryBridge()
    const updateTask = vi.spyOn(bridge, 'updateTask')
    const store = createTaskStore(bridge, 'inbox', fixedIds('task-1'))
    const created = await store.add('Write')
    expect(created).not.toBeNull()
    if (!created) return

    expect(await store.save(created, { title: 'Write', priority: 0 })).toBe(true)
    expect(updateTask).not.toHaveBeenCalled()
  })

  it('rejects an empty title and a stale version without dropping the task', async () => {
    const bridge = new MemoryBridge()
    const store = createTaskStore(bridge, 'inbox', fixedIds('task-1'))
    const created = await store.add('Write')
    expect(created).not.toBeNull()
    if (!created) return

    expect(await store.save(created, { title: '   ' })).toBe(false)
    expect(store.error.value).toBe('INVALID_TITLE')
    expect(store.tasks.value[0]?.title).toBe('Write')

    await bridge.updateTask(created.id, created.version, { status: 'done' })
    expect(await store.save(created, { title: 'Changed' })).toBe(false)
    expect(store.error.value).toBe('VERSION_CONFLICT')
    expect(store.tasks.value[0]?.title).toBe('Write')
    expect(store.tasks.value[0]?.version).toBe(1)
  })

  it('reschedules overdue all-day, timed and range tasks onto one date', async () => {
    const bridge = new MemoryBridge()
    const store = createTaskStore(bridge, 'inbox', fixedIds('a', 'b', 'c', 'd'))
    const allDay = await store.add('All day', { dueLocalDate: '2026-12-18' })
    const timed = await store.add('Timed', { dueAt: '2026-12-18T01:00:00.000Z' })
    const range = await store.add('Range', {
      startAt: '2026-12-17T01:00:00.000Z',
      dueAt: '2026-12-18T02:00:00.000Z'
    })
    const settled = await store.add('Today', { dueLocalDate: '2026-12-19' })
    expect([allDay, timed, range, settled].every(Boolean)).toBe(true)
    if (!allDay || !timed || !range || !settled) return

    const result = await store.reschedule(
      [allDay.id, timed.id, range.id, settled.id, 'missing'],
      '2026-12-19'
    )
    expect(result).toEqual({ moved: 4, failed: 0 })
    for (const task of store.tasks.value) {
      expect(task.dueLocalDate).toBe('2026-12-19')
      expect(task.allDay).toBe(true)
      expect(task.startAt).toBeNull()
      expect(task.dueAt).toBeNull()
    }
    // A task already on today is not rewritten.
    expect(store.tasks.value.find((task) => task.id === settled.id)?.version).toBe(1)
    expect(store.error.value).toBeNull()
  })

  it('reports reschedule validation and bridge failures', async () => {
    const bridge = new MemoryBridge()
    const store = createTaskStore(bridge, 'inbox', fixedIds('a'))
    const created = await store.add('Late', { dueLocalDate: '2026-12-18' })
    expect(created).not.toBeNull()
    if (!created) return

    expect(await store.reschedule([created.id], '2026/12/19')).toEqual({ moved: 0, failed: 1 })
    expect(store.error.value).toBe('INVALID_DATE')

    bridge.updateTask = async () => {
      throw new Error('offline')
    }
    expect(await store.reschedule([created.id], '2026-12-19')).toEqual({ moved: 0, failed: 1 })
    expect(store.error.value).toBe('SAVE_FAILED')
    expect(store.tasks.value[0]?.dueLocalDate).toBe('2026-12-18')
  })
})

describe('project list store', () => {
  it('creates typed project lists, nests a child and adds tasks to the active list', async () => {
    const bridge = new MemoryBridge()
    const store = createTaskStore(bridge, 'list-inbox', fixedIds('parent', 'child', 'task'))
    await store.refresh()
    const parent = await store.addList({
      name: '发布计划',
      description: '上线前准备',
      color: '#3B82F6',
      icon: 'rocket',
      parentId: null,
      layout: 'card'
    })
    expect(parent).not.toBeNull()
    expect(parent?.layout).toBe('card')
    expect(parent?.color).toBe('#3B82F6')
    expect(parent?.icon).toBe('rocket')
    const child = await store.addList({
      name: '发布检查',
      parentId: parent?.id,
      layout: 'table'
    })
    expect(child?.parentId).toBe(parent?.id)
    expect(store.lists.value.some((list) => list.id === child?.id)).toBe(true)

    await store.add('检查监控告警', parent?.id)
    expect(store.tasks.value[0]?.listId).toBe(parent?.id)
  })

  it('rejects an unknown parent and an invalid color', async () => {
    const store = createTaskStore(new MemoryBridge(), 'list-inbox', fixedIds('bad-parent', 'bad-color'))
    await store.refresh()
    expect(await store.addList({ name: '子项目', parentId: 'missing' })).toBeNull()
    expect(store.listError.value).toBe('INVALID_LIST_PARENT')
    expect(await store.addList({ name: '颜色错误', color: 'blue' })).toBeNull()
    expect(store.listError.value).toBe('INVALID_LIST')
    expect(await store.addList({ name: '图标错误', icon: 'not valid!' })).toBeNull()
    expect(store.listError.value).toBe('INVALID_LIST')
  })
})

describe('project list actions', () => {
  it('edits, reorders, and deletes only empty project lists', async () => {
    const bridge = new MemoryBridge()
    const store = createTaskStore(bridge, 'list-inbox', fixedIds('project', 'child', 'task'))
    await store.refresh()
    const project = await store.addList({
      name: '项目',
      description: '原描述',
      color: '#3B82F6',
      icon: 'folder',
      layout: 'list',
      sortOrder: 1
    })
    const child = await store.addList({ name: '子项目', parentId: project?.id, sortOrder: 2 })
    const updated = await store.updateList({
      id: project!.id,
      expectedVersion: project!.version,
      name: '项目改名',
      description: '新描述',
      color: '#10B981',
      icon: 'briefcase',
      parentId: null,
      layout: 'table',
      sortOrder: -1
    })
    expect(updated?.name).toBe('项目改名')
    expect(updated?.icon).toBe('briefcase')
    expect(updated?.layout).toBe('table')
    expect(updated?.sortOrder).toBe(-1)
    expect(updated?.version).toBe(2)

    expect(await store.deleteList(child!.id, child!.version)).toBe(true)
    expect(store.lists.value.some((list) => list.id === child!.id)).toBe(false)

    await store.add('项目任务', project!.id)
    expect(await store.deleteList(project!.id, updated!.version)).toBe(false)
    expect(store.listError.value).toBe('LIST_NOT_EMPTY')
  })
})
