import { CrepeBuilder } from '@milkdown/crepe/builder'
import { blockEdit } from '@milkdown/crepe/feature/block-edit'
import { cursor } from '@milkdown/crepe/feature/cursor'
import { imageBlock } from '@milkdown/crepe/feature/image-block'
import { linkTooltip } from '@milkdown/crepe/feature/link-tooltip'
import { listItem } from '@milkdown/crepe/feature/list-item'
import { placeholder } from '@milkdown/crepe/feature/placeholder'
import { table } from '@milkdown/crepe/feature/table'
import { toolbar } from '@milkdown/crepe/feature/toolbar'
import { commandsCtx, editorViewCtx } from '@milkdown/kit/core'
import { redoCommand, undoCommand } from '@milkdown/kit/plugin/history'
import {
  addBlockTypeCommand,
  clearTextInCurrentBlockCommand,
  codeBlockSchema
} from '@milkdown/kit/preset/commonmark'
import { insert } from '@milkdown/kit/utils'
import { redoDepth, undoDepth } from '@milkdown/kit/prose/history'
import { PluginKey, TextSelection } from '@milkdown/kit/prose/state'
import type { EditorState as ProseEditorState } from '@milkdown/kit/prose/state'

import '@milkdown/crepe/theme/common/prosemirror.css'
import '@milkdown/crepe/theme/common/reset.css'
import '@milkdown/crepe/theme/common/cursor.css'
import '@milkdown/crepe/theme/common/list-item.css'
import '@milkdown/crepe/theme/common/link-tooltip.css'
import '@milkdown/crepe/theme/common/image-block.css'
import '@milkdown/crepe/theme/common/block-edit.css'
import '@milkdown/crepe/theme/common/placeholder.css'
import '@milkdown/crepe/theme/common/toolbar.css'
import '@milkdown/crepe/theme/common/code-mirror.css'
import '@milkdown/crepe/theme/common/table.css'
import '@milkdown/crepe/theme/frame.css'
import '../milkdown.css'
import { crepeLocale } from '../milkdown-locale'

export interface MilkdownEngineOptions {
  root: HTMLElement
  markdown: string
  placeholder: string
  signal?: AbortSignal
  onMarkdownUpdated: (value: string) => void
  onHistoryChange: (canUndo: boolean, canRedo: boolean) => void
  /** Opens the host link dialog; engine inserts the link once the user confirms. */
  requestLink?: () => void
}

const SLASH_ICONS = {
  mermaid: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="5" rx="1"/><rect x="14" y="16" width="7" height="5" rx="1"/><path d="M6.5 8v4a2 2 0 0 0 2 2h5a2 2 0 0 1 2 2v0"/><path d="M14.5 13.5l1.5 2.5 1.5-2.5"/></svg>`,
  link: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l2-2a5 5 0 0 0-7.07-7.07l-1.15 1.15"/><path d="M14 11a5 5 0 0 0-7.54-.54l-2 2a5 5 0 0 0 7.07 7.07l1.15-1.15"/></svg>`,
  calendar: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="17" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>`,
  template: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h8M8 9h2"/></svg>`
} as const

const MEETING_TEMPLATE = [
  '## 会议纪要',
  '',
  '**时间：** ',
  '',
  '**参与人：** ',
  '',
  '### 议题',
  '',
  '- ',
  '',
  '### 结论',
  '',
  '- ',
  '',
  '### 待办',
  '',
  '- [ ] '
].join('\n')

const WEEKLY_TEMPLATE = [
  '## 本周目标',
  '',
  '- [ ] ',
  '',
  '## 每日安排',
  '',
  '| 日期 | 重点事项 |',
  '| --- | --- |',
  '| 周一 |  |',
  '| 周二 |  |',
  '| 周三 |  |',
  '| 周四 |  |',
  '| 周五 |  |',
  '',
  '## 复盘',
  '',
  '- 完成情况：',
  '- 下周改进：'
].join('\n')

function currentDateLabel(): string {
  const now = new Date()
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0')
  ].join('-')
}

function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException('Milkdown engine load aborted', 'AbortError')
  }
}

/**
 * One long-lived Milkdown CrepeBuilder instance. Switching notes replaces the
 * document through setMarkdown instead of rebuilding the editor.
 */
export class MilkdownEngine {
  private readonly historyKey = new PluginKey('history')
  private emptyHistoryState: unknown = null
  private disposed = false
  private lastUndo = false
  private lastRedo = false

  private constructor(
    private readonly builder: CrepeBuilder,
    private readonly notifyHistory: (canUndo: boolean, canRedo: boolean) => void,
    private readonly onMarkdownUpdated: (value: string) => void
  ) {}

  static async create(options: MilkdownEngineOptions): Promise<MilkdownEngine> {
    assertNotAborted(options.signal)

    // Heavy pieces are separate dynamic imports (CodeMirror 6 + language data,
    // KaTeX-backed LaTeX feature + its CSS, Mermaid preview code).
    const [
      codeMirrorModule,
      languageData,
      cmTheme,
      mermaid,
      latexModule
    ] = await Promise.all([
      import('@milkdown/crepe/feature/code-mirror'),
      import('@codemirror/language-data'),
      import('./cmTheme'),
      import('./mermaidPreview'),
      import('@milkdown/crepe/feature/latex'),
      import('@milkdown/crepe/theme/common/latex.css')
    ])
    assertNotAborted(options.signal)

    const { codeMirror } = codeMirrorModule
    const { latex } = latexModule

    const builder = new CrepeBuilder({
      root: options.root,
      defaultValue: options.markdown,
      ariaLabel: 'Markdown 编辑器',
      tabIndent: true,
      locale: crepeLocale
    })
      .addFeature(cursor)
      .addFeature(listItem)
      .addFeature(linkTooltip)
      .addFeature(imageBlock)
      .addFeature(blockEdit, {
        buildMenu: (builder) => {
          const group = builder.addGroup('insert', '插入')
          group.addItem('mermaid', {
            label: 'Mermaid 流程图',
            icon: SLASH_ICONS.mermaid,
            onRun: (ctx) => {
              const commands = ctx.get(commandsCtx)
              commands.call(clearTextInCurrentBlockCommand.key)
              commands.call(addBlockTypeCommand.key, {
                nodeType: codeBlockSchema.type(ctx),
                attrs: { language: 'Mermaid' }
              })
              ctx.get(editorViewCtx).focus()
            }
          })
          group.addItem('date', {
            label: '当前日期',
            icon: SLASH_ICONS.calendar,
            onRun: (ctx) => {
              const view = ctx.get(editorViewCtx)
              const { state } = view
              const { $from } = state.selection
              view.dispatch(
                state.tr.insertText(currentDateLabel(), $from.start(), $from.end()).scrollIntoView()
              )
              view.focus()
            }
          })
          group.addItem('link', {
            label: '超链接',
            icon: SLASH_ICONS.link,
            onRun: (ctx) => {
              const view = ctx.get(editorViewCtx)
              const { state } = view
              const { $from } = state.selection
              view.dispatch(state.tr.delete($from.start(), $from.end()))
              view.focus()
              if (options.requestLink) {
                options.requestLink()
              } else {
                insert('[链接文字](https://example.com)', true)(ctx)
              }
            }
          })
          group.addItem('meeting-template', {
            label: '会议纪要模板',
            icon: SLASH_ICONS.template,
            onRun: (ctx) => {
              const commands = ctx.get(commandsCtx)
              commands.call(clearTextInCurrentBlockCommand.key)
              insert(MEETING_TEMPLATE, false)(ctx)
              ctx.get(editorViewCtx).focus()
            }
          })
          group.addItem('weekly-template', {
            label: '周计划模板',
            icon: SLASH_ICONS.template,
            onRun: (ctx) => {
              const commands = ctx.get(commandsCtx)
              commands.call(clearTextInCurrentBlockCommand.key)
              insert(WEEKLY_TEMPLATE, false)(ctx)
              ctx.get(editorViewCtx).focus()
            }
          })
        }
      })
      .addFeature(placeholder, { text: options.placeholder })
      .addFeature(toolbar)
      .addFeature(codeMirror, {
        languages: [...languageData.languages, mermaid.mermaidLanguage],
        theme: cmTheme.plannaCmExtensions,
        extensions: [cmTheme.plannaCmLineWrapping],
        renderPreview: mermaid.renderCodePreview
      })
      .addFeature(table)
      .addFeature(latex)

    const engine = new MilkdownEngine(
      builder,
      options.onHistoryChange,
      options.onMarkdownUpdated
    )

    builder.on((listener) => {
      listener.markdownUpdated((_ctx, value) => {
        if (engine.disposed) return
        engine.onMarkdownUpdated(value)
      })
      listener.stateUpdated((_ctx, state) => {
        if (engine.disposed) return
        engine.syncHistory(state)
      })
    })

    await builder.create()
    if (options.signal?.aborted) {
      await builder.destroy()
      throw new DOMException('Milkdown engine load aborted', 'AbortError')
    }

    builder.editor.action((ctx) => {
      engine.captureHistoryBaseline(ctx.get(editorViewCtx).state)
    })
    return engine
  }

  private captureHistoryBaseline(state: ProseEditorState): void {
    this.emptyHistoryState = this.historyKey.getState(state)
  }

  private syncHistory(state: ProseEditorState): void {
    const nextUndo = undoDepth(state) > 0
    const nextRedo = redoDepth(state) > 0
    if (nextUndo === this.lastUndo && nextRedo === this.lastRedo) return
    this.lastUndo = nextUndo
    this.lastRedo = nextRedo
    this.notifyHistory(nextUndo, nextRedo)
  }

  /** Pushes the current undo/redo availability to the UI. */
  emitHistory(): void {
    if (this.disposed) return
    this.builder.editor.action((ctx) => {
      const state = ctx.get(editorViewCtx).state
      this.lastUndo = undoDepth(state) > 0
      this.lastRedo = redoDepth(state) > 0
      this.notifyHistory(this.lastUndo, this.lastRedo)
    })
  }

  resetHistory(): void {
    if (this.disposed || !this.emptyHistoryState) return
    this.builder.editor.action((ctx) => {
      const view = ctx.get(editorViewCtx)
      const tr = view.state.tr
        .setMeta(this.historyKey, { redo: false, historyState: this.emptyHistoryState })
        .setMeta('addToHistory', false)
      view.dispatch(tr)
      this.syncHistory(view.state)
    })
  }

  /** Replaces the document for another note without adding to undo history. */
  replaceNoteContent(markdown: string): string {
    if (this.disposed) return markdown
    this.builder.setMarkdown(markdown, { addToHistory: false })
    this.resetHistory()
    return this.builder.getMarkdown()
  }

  /** Applies an external update to the same note; returns the serialized form. */
  applyExternalMarkdown(markdown: string): string {
    if (this.disposed) return markdown
    this.builder.setMarkdown(markdown, { addToHistory: false })
    return this.builder.getMarkdown()
  }

  /** Applies source-mode edits as one undoable history step. */
  applySourceEdits(markdown: string): string {
    if (this.disposed) return markdown
    this.builder.setMarkdown(markdown, { addToHistory: true })
    return this.builder.getMarkdown()
  }

  getMarkdown(): string {
    if (this.disposed) return ''
    return this.builder.getMarkdown()
  }

  focus(): void {
    if (this.disposed) return
    this.builder.editor.action((ctx) => {
      ctx.get(editorViewCtx).focus()
    })
  }

  undo(): void {
    this.runHistory('undo')
  }

  redo(): void {
    this.runHistory('redo')
  }

  private runHistory(kind: 'undo' | 'redo'): void {
    if (this.disposed) return
    this.builder.editor.action((ctx) => {
      const commands = ctx.get(commandsCtx)
      commands.call(kind === 'undo' ? undoCommand.key : redoCommand.key)
      const view = ctx.get(editorViewCtx)
      view.focus()
      this.syncHistory(view.state)
    })
  }

  /** Inserts a Markdown link at the current cursor position. */
  insertLink(text: string, url: string): void {
    if (this.disposed) return
    const label = text.trim() || url
    const escapedLabel = label.replace(/([\\\[\]])/g, '\\$1')
    const safeTarget = url
      .replace(/\(/g, '%28')
      .replace(/\)/g, '%29')
      .replace(/\s/g, '%20')
    this.builder.editor.action((ctx) => {
      insert(`[${escapedLabel}](${safeTarget})`, true)(ctx)
      ctx.get(editorViewCtx).focus()
    })
  }

  scrollToOutline(entry: { headingIndex: number; line: number }): void {
    if (this.disposed) return
    this.builder.editor.action((ctx) => {
      const view = ctx.get(editorViewCtx)
      const headings: number[] = []
      view.state.doc.descendants((node, pos) => {
        if (node.type.name === 'heading') {
          headings.push(pos)
          return false
        }
        return true
      })
      const pos = headings[entry.headingIndex]
      if (pos === undefined) return
      const dom = view.nodeDOM(pos)
      if (dom instanceof HTMLElement) {
        dom.scrollIntoView({ block: 'start', behavior: 'smooth' })
        dom.classList.remove('planna-md-flash')
        void dom.offsetWidth
        dom.classList.add('planna-md-flash')
        window.setTimeout(() => dom.classList.remove('planna-md-flash'), 1200)
      }
      const selection = TextSelection.near(view.state.doc.resolve(pos + 1))
      view.dispatch(view.state.tr.setSelection(selection))
      view.focus()
    })
  }

  async destroy(): Promise<void> {
    if (this.disposed) return
    this.disposed = true
    await this.builder.destroy()
  }
}
