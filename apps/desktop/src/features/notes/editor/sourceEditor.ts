import { basicSetup } from 'codemirror'
import { EditorState as CodeMirrorState, Prec } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { markdown as markdownLanguage } from '@codemirror/lang-markdown'
import { languages as cmLanguages } from '@codemirror/language-data'
import { syntaxHighlighting } from '@codemirror/language'
import {
  indentWithTab,
  redo as cmRedo,
  redoDepth as cmRedoDepth,
  undo as cmUndo,
  undoDepth as cmUndoDepth
} from '@codemirror/commands'
import { plannaCmTheme, plannaHighlightStyle } from './cmTheme'

export interface SourceEditorOptions {
  parent: HTMLElement
  initialValue: string
  onDocChange: (value: string) => void
  onHistoryChange: (canUndo: boolean, canRedo: boolean) => void
  onToggleMode: () => void
}

/** Lazily imported CodeMirror 6 Markdown source editor (one instance, reused). */
export class SourceEditorHandle {
  private readonly view: EditorView
  private destroyed = false
  private lastUndo = false
  private lastRedo = false

  constructor(private readonly options: SourceEditorOptions) {
    this.view = new EditorView({
      parent: options.parent,
      state: this.buildState(options.initialValue)
    })
  }

  private buildState(value: string): CodeMirrorState {
    return CodeMirrorState.create({
      doc: value,
      extensions: [
        basicSetup,
        markdownLanguage({ codeLanguages: cmLanguages }),
        keymap.of([indentWithTab]),
        Prec.highest(
          keymap.of([
            {
              key: 'Mod-/',
              run: () => {
                this.options.onToggleMode()
                return true
              }
            }
          ])
        ),
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({
          'aria-label': 'Markdown 源码编辑器',
          spellcheck: 'false'
        }),
        plannaCmTheme,
        syntaxHighlighting(plannaHighlightStyle),
        EditorView.updateListener.of((update) => {
          if (this.destroyed) return
          if (update.docChanged) this.options.onDocChange(update.state.doc.toString())
          this.syncHistory(update.state)
        })
      ]
    })
  }

  private syncHistory(state: CodeMirrorState): void {
    const nextUndo = cmUndoDepth(state) > 0
    const nextRedo = cmRedoDepth(state) > 0
    if (nextUndo === this.lastUndo && nextRedo === this.lastRedo) return
    this.lastUndo = nextUndo
    this.lastRedo = nextRedo
    this.options.onHistoryChange(nextUndo, nextRedo)
  }

  emitHistory(): void {
    if (this.destroyed) return
    const state = this.view.state
    this.lastUndo = cmUndoDepth(state) > 0
    this.lastRedo = cmRedoDepth(state) > 0
    this.options.onHistoryChange(this.lastUndo, this.lastRedo)
  }

  getValue(): string {
    return this.destroyed ? '' : this.view.state.doc.toString()
  }

  setValue(value: string): void {
    if (this.destroyed) return
    this.view.setState(this.buildState(value))
    this.emitHistory()
  }

  focus(): void {
    if (this.destroyed) return
    this.view.focus()
  }

  undo(): void {
    if (this.destroyed) return
    cmUndo(this.view)
    this.view.focus()
  }

  redo(): void {
    if (this.destroyed) return
    cmRedo(this.view)
    this.view.focus()
  }

  scrollToLine(lineIndex: number): void {
    if (this.destroyed) return
    const lineCount = this.view.state.doc.lines
    const line = Math.max(1, Math.min(lineIndex + 1, lineCount))
    const lineInfo = this.view.state.doc.line(line)
    this.view.dispatch({
      selection: { anchor: lineInfo.from, head: lineInfo.to },
      effects: EditorView.scrollIntoView(lineInfo.from, { y: 'start' })
    })
    this.view.focus()
  }

  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    this.view.destroy()
    this.view.dom.remove()
  }
}

export function createSourceEditor(options: SourceEditorOptions): SourceEditorHandle {
  return new SourceEditorHandle(options)
}
