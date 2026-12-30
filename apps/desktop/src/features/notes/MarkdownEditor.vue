<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useWorkspaceStore } from '../../app/workspace'
import { matchesShortcut } from '../../shared/shortcuts'
import type { MilkdownEngine } from './editor/milkdownEngine'
import type { SourceEditorHandle } from './editor/sourceEditor'

type EditorMode = 'wysiwyg' | 'source'

const props = withDefaults(
  defineProps<{
    modelValue: string
    noteKey: string
    placeholder?: string
  }>(),
  { placeholder: '开始书写 Markdown…' }
)

const emit = defineEmits<{
  'update:modelValue': [value: string]
  save: []
  'history-change': [canUndo: boolean, canRedo: boolean]
  'mode-change': [mode: EditorMode]
}>()

const workspace = useWorkspaceStore()
const host = ref<HTMLDivElement | null>(null)
const sourceHost = ref<HTMLDivElement | null>(null)
const mode = ref<EditorMode>('wysiwyg')
const markdown = ref(props.modelValue)
const canUndo = ref(false)
const canRedo = ref(false)
const linkDialogOpen = ref(false)
const linkText = ref('')
const linkUrl = ref('')
const linkError = ref('')
const linkUrlInput = ref<HTMLInputElement | null>(null)

type EngineModule = typeof import('./editor/milkdownEngine')
type SourceModule = typeof import('./editor/sourceEditor')

let engine: MilkdownEngine | null = null
let sourceEditor: SourceEditorHandle | null = null
let engineModulePromise: Promise<EngineModule> | null = null
let sourceModulePromise: Promise<SourceModule> | null = null
let loadAbort: AbortController | null = null
let initPromise: Promise<void> | null = null
let modeTransition: Promise<void> | null = null
let ready = false
let unmounted = false
let touched = false
let initialSerialized = ''
let lastEmitted = props.modelValue
let externalSerialized: string | null = null
let sourceBaseline = ''

function currentMode(): EditorMode {
  return mode.value
}

function emitMode(next: EditorMode): void {
  if (mode.value === next) return
  mode.value = next
  emit('mode-change', next)
}

function openLinkDialog(): void {
  linkText.value = ''
  linkUrl.value = ''
  linkError.value = ''
  linkDialogOpen.value = true
  void nextTick(() => linkUrlInput.value?.focus())
}

function cancelLinkDialog(): void {
  linkDialogOpen.value = false
  linkError.value = ''
  engine?.focus()
}

function normalizeLinkUrl(raw: string): string | null {
  const value = raw.trim()
  if (!value) return null
  if (/^(https?:\/\/|mailto:|tel:)/i.test(value)) return value
  if (value.startsWith('#') || (value.startsWith('/') && !value.startsWith('//'))) return value
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) return null
  const candidate = `https://${value}`
  try {
    new URL(candidate)
    return candidate
  } catch {
    return null
  }
}

function submitLinkDialog(): void {
  const url = normalizeLinkUrl(linkUrl.value)
  if (!url) {
    linkError.value = '请输入有效的链接地址（如 https://example.com）'
    return
  }
  engine?.insertLink(linkText.value, url)
  linkDialogOpen.value = false
  linkError.value = ''
}

function setHistory(undo: boolean, redo: boolean): void {
  if (canUndo.value === undo && canRedo.value === redo) return
  canUndo.value = undo
  canRedo.value = redo
  emit('history-change', undo, redo)
}

function resetHistory(): void {
  setHistory(false, false)
}

function applyFromEditor(value: string): void {
  if (externalSerialized !== null) {
    if (value === externalSerialized) {
      externalSerialized = null
      markdown.value = value
      return
    }
    externalSerialized = null
  }
  markdown.value = value
  touched = true
  if (value === lastEmitted) return
  lastEmitted = value
  emit('update:modelValue', value)
}

function applyFromSource(value: string): void {
  markdown.value = value
  touched = true
  if (value === lastEmitted) return
  lastEmitted = value
  emit('update:modelValue', value)
}

async function createEngine(controller: AbortController, initialValue: string): Promise<void> {
  if (!engineModulePromise) engineModulePromise = import('./editor/milkdownEngine')
  const module = await engineModulePromise
  if (unmounted || controller.signal.aborted || !host.value) return

  const instance = await module.MilkdownEngine.create({
    root: host.value,
    markdown: initialValue,
    placeholder: props.placeholder,
    signal: controller.signal,
    onMarkdownUpdated: (value) => {
      if (unmounted || mode.value !== 'wysiwyg') return
      applyFromEditor(value)
    },
    onHistoryChange: (undo, redo) => {
      if (unmounted || mode.value !== 'wysiwyg') return
      setHistory(undo, redo)
    },
    requestLink: openLinkDialog
  })

  if (unmounted || controller.signal.aborted) {
    await instance.destroy().catch(() => undefined)
    return
  }

  engine = instance
  ready = true
  markdown.value = props.modelValue
  lastEmitted = props.modelValue
  touched = false
  initialSerialized = instance.getMarkdown()

  if (props.modelValue !== initialValue) {
    if (mode.value === 'source') {
      const serialized = instance.replaceNoteContent(props.modelValue)
      markdown.value = serialized
      lastEmitted = props.modelValue
      initialSerialized = serialized
      externalSerialized = serialized
    } else {
      applyNoteSwitch(props.modelValue)
    }
  } else {
    instance.emitHistory()
  }
}

function initialize(): void {
  if (initPromise || unmounted) return
  const controller = new AbortController()
  loadAbort = controller
  initPromise = (async () => {
    try {
      await createEngine(controller, props.modelValue)
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
      console.error('[Planna] 无法加载 Milkdown 编辑器', error)
      initPromise = null
    }
  })()
}

/** Replaces document content when switching notes without rebuilding the engine. */
function applyNoteSwitch(value: string): void {
  if (linkDialogOpen.value) {
    linkDialogOpen.value = false
    linkError.value = ''
  }
  markdown.value = value
  lastEmitted = value
  touched = false
  externalSerialized = null
  if (mode.value !== 'wysiwyg') emitMode('wysiwyg')
  if (engine && ready) {
    const serialized = engine.replaceNoteContent(value)
    initialSerialized = serialized
    externalSerialized = serialized
    resetHistory()
  } else {
    initialSerialized = value
  }
  // A hidden source editor is reset with the new note and fresh undo history.
  sourceEditor?.setValue(value)
}

function applyExternalValue(value: string): void {
  markdown.value = value
  lastEmitted = value
  touched = false
  if (mode.value === 'source') {
    sourceEditor?.setValue(value)
    return
  }
  if (!engine || !ready) return
  const serialized = engine.applyExternalMarkdown(value)
  initialSerialized = serialized
  externalSerialized = serialized
}

function flush(): string {
  if (mode.value === 'source' && sourceEditor) {
    const value = sourceEditor.getValue()
    markdown.value = value
    if (value !== lastEmitted) {
      lastEmitted = value
      emit('update:modelValue', value)
    }
    return value
  }
  const value = engine && ready ? engine.getMarkdown() : markdown.value
  markdown.value = value
  if (value !== initialSerialized) touched = true
  if (touched && value !== lastEmitted) {
    lastEmitted = value
    emit('update:modelValue', value)
  }
  return value
}

async function ensureSourceEditor(initialValue: string): Promise<boolean> {
  if (!sourceModulePromise) sourceModulePromise = import('./editor/sourceEditor')
  const module = await sourceModulePromise
  if (unmounted || !sourceHost.value) return false
  if (!sourceEditor) {
    sourceEditor = module.createSourceEditor({
      parent: sourceHost.value,
      initialValue,
      onDocChange: (value) => {
        if (mode.value === 'source') applyFromSource(value)
      },
      onHistoryChange: (undo, redo) => {
        if (mode.value === 'source') setHistory(undo, redo)
      },
      onToggleMode: () => {
        void toggleMode()
      }
    })
  } else {
    sourceEditor.setValue(initialValue)
  }
  return true
}

function toggleMode(): Promise<void> {
  if (modeTransition) return modeTransition
  const run = async (): Promise<void> => {
    if (mode.value === 'wysiwyg') {
      flush()
      const value = markdown.value
      const ok = await ensureSourceEditor(value)
      if (!ok || unmounted || currentMode() !== 'wysiwyg') return
      sourceBaseline = value
      emitMode('source')
      await nextTick()
      if (unmounted || currentMode() !== 'source' || !sourceEditor) return
      sourceEditor.emitHistory()
      sourceEditor.focus()
      return
    }

    const value = sourceEditor ? sourceEditor.getValue() : markdown.value
    const sourceChanged = value !== sourceBaseline
    markdown.value = value
    if (value !== lastEmitted) {
      lastEmitted = value
      touched = true
      emit('update:modelValue', value)
    }
    emitMode('wysiwyg')
    await nextTick()
    if (unmounted || currentMode() !== 'wysiwyg') return
    if (engine && ready) {
      if (sourceChanged) {
        const serialized = engine.applySourceEdits(value)
        initialSerialized = serialized
        externalSerialized = serialized
        touched = false
      }
      engine.emitHistory()
      engine.focus()
    }
  }
  modeTransition = run().finally(() => {
    modeTransition = null
  })
  return modeTransition
}

function focus(): void {
  if (mode.value === 'source') {
    sourceEditor?.focus()
    return
  }
  engine?.focus()
}

function runHistory(kind: 'undo' | 'redo'): void {
  if (mode.value === 'source') {
    if (kind === 'undo') sourceEditor?.undo()
    else sourceEditor?.redo()
    return
  }
  if (kind === 'undo') engine?.undo()
  else engine?.redo()
}

function scrollToOutline(entry: { headingIndex: number; line: number }): void {
  if (mode.value === 'source') {
    sourceEditor?.scrollToLine(entry.line)
    return
  }
  if (!engine || !ready) return
  engine.scrollToOutline(entry)
}

function onKeydown(event: KeyboardEvent): void {
  if (event.defaultPrevented) return
  if (matchesShortcut(event, workspace.shortcuts.noteSave)) {
    event.preventDefault()
    flush()
    emit('save')
    return
  }
  if (matchesShortcut(event, workspace.shortcuts.noteToggleMode)) {
    event.preventDefault()
    void toggleMode()
  }
}

watch(
  [() => props.noteKey, () => props.modelValue],
  ([noteKey, value], previous) => {
    const [previousKey, previousValue] = previous ?? []
    if (noteKey !== previousKey) {
      applyNoteSwitch(value)
      if (!ready && !initPromise) initialize()
      return
    }
    if (value === lastEmitted || value === previousValue) return
    applyExternalValue(value)
  }
)

onMounted(() => {
  initialize()
})

onBeforeUnmount(() => {
  unmounted = true
  linkDialogOpen.value = false
  loadAbort?.abort()
  loadAbort = null
  const currentEngine = engine
  engine = null
  ready = false
  if (currentEngine) void currentEngine.destroy().catch(() => undefined)
  const currentSource = sourceEditor
  sourceEditor = null
  if (currentSource) currentSource.destroy()
})

defineExpose({
  flush,
  focus,
  toggleMode,
  undo: () => runHistory('undo'),
  redo: () => runHistory('redo'),
  scrollToOutline
})
</script>

<template>
  <div class="planna-editor" @keydown="onKeydown">
    <div v-show="mode === 'wysiwyg'" ref="host" class="planna-milkdown" />
    <div v-show="mode === 'source'" ref="sourceHost" class="planna-source" />
  </div>

  <Teleport to="body">
    <div
      v-if="linkDialogOpen"
      class="fixed inset-0 z-[100] flex items-center justify-center bg-black/35 p-4 backdrop-blur-[2px]"
      @click.self="cancelLinkDialog"
    >
      <form
        class="w-[min(380px,100%)] rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-4 text-[var(--text)] shadow-[var(--shadow-overlay)]"
        @submit.prevent="submitLinkDialog"
        @keydown.esc.prevent="cancelLinkDialog"
      >
        <h3 class="m-0 text-[14px] font-semibold tracking-[-0.01em]">插入超链接</h3>
        <label class="mt-3 block text-[11.5px] text-[var(--text-muted)]">
          链接文字
          <input
            v-model="linkText"
            type="text"
            class="mt-1 h-8 w-full rounded-md border border-[var(--border)] bg-[var(--panel-raised)] px-2.5 text-[12.5px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
            placeholder="可选，默认使用链接地址"
          />
        </label>
        <label class="mt-2.5 block text-[11.5px] text-[var(--text-muted)]">
          链接地址
          <input
            ref="linkUrlInput"
            v-model="linkUrl"
            type="text"
            class="mt-1 h-8 w-full rounded-md border border-[var(--border)] bg-[var(--panel-raised)] px-2.5 text-[12.5px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
            placeholder="https://example.com"
          />
        </label>
        <p v-if="linkError" class="mt-2 mb-0 text-[11.5px] text-[var(--danger)]" role="alert">
          {{ linkError }}
        </p>
        <div class="mt-4 flex justify-end gap-2">
          <button
            type="button"
            class="h-8 rounded-lg px-3 text-[12.5px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--fill)]"
            @click="cancelLinkDialog"
          >
            取消
          </button>
          <button
            type="submit"
            class="h-8 rounded-lg bg-[var(--accent)] px-3 text-[12.5px] font-medium text-[var(--accent-fg)] transition-[filter] hover:brightness-105"
          >
            插入
          </button>
        </div>
      </form>
    </div>
  </Teleport>
</template>
