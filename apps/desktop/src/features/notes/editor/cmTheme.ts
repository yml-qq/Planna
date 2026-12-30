import { EditorView } from '@codemirror/view'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { tags as t } from '@lezer/highlight'

/** CodeMirror 6 theme mapped onto the Planna design tokens. */
export const plannaCmTheme = EditorView.theme({
  '&': {
    backgroundColor: 'transparent',
    color: 'var(--text)'
  },
  '&.cm-focused': {
    outline: 'none'
  },
  '.cm-scroller': {
    fontFamily:
      "'Cascadia Code', 'JetBrains Mono', Consolas, ui-monospace, SFMono-Regular, monospace",
    lineHeight: '1.7'
  },
  '.cm-content': {
    caretColor: 'var(--accent)'
  },
  '.cm-cursor, .cm-dropCursor': {
    borderLeftColor: 'var(--accent)'
  },
  '.cm-gutters': {
    backgroundColor: 'transparent',
    border: 'none',
    color: 'var(--text-soft)'
  },
  '.cm-activeLine': {
    backgroundColor: 'var(--fill)'
  },
  '.cm-activeLineGutter': {
    backgroundColor: 'transparent'
  },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
    backgroundColor: 'var(--selection)'
  },
  '.cm-matchingBracket, .cm-nonmatchingBracket': {
    backgroundColor: 'var(--fill-strong)',
    outline: '1px solid var(--border-strong)'
  },
  '.cm-tooltip': {
    backgroundColor: 'var(--panel-raised)',
    border: '1px solid var(--border)',
    borderRadius: '8px',
    boxShadow: 'var(--shadow-sm)',
    color: 'var(--text)'
  },
  '.cm-panels': {
    backgroundColor: 'var(--panel-raised)',
    color: 'var(--text)'
  },
  '.cm-searchMatch': {
    backgroundColor: 'color-mix(in srgb, var(--accent) 22%, transparent)',
    outline: '1px solid color-mix(in srgb, var(--accent) 45%, transparent)'
  },
  '.cm-searchMatch.cm-searchMatch-selected': {
    backgroundColor: 'color-mix(in srgb, var(--accent) 36%, transparent)'
  }
})

export const plannaHighlightStyle = HighlightStyle.define([
  {
    tag: [t.heading1, t.heading2, t.heading3, t.heading4, t.heading5, t.heading6],
    color: 'var(--text)',
    fontWeight: '700'
  },
  { tag: t.strong, color: 'var(--text)', fontWeight: '700' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.strikethrough, textDecoration: 'line-through' },
  {
    tag: [
      t.keyword,
      t.operatorKeyword,
      t.controlKeyword,
      t.modifier,
      t.definitionKeyword,
      t.self
    ],
    color: 'var(--accent)',
    fontWeight: '600'
  },
  { tag: [t.string, t.regexp, t.escape, t.character], color: 'var(--success)' },
  { tag: [t.number, t.bool, t.null, t.atom], color: 'var(--warning)' },
  {
    tag: [t.comment, t.lineComment, t.blockComment, t.docComment],
    color: 'var(--text-muted)',
    fontStyle: 'italic'
  },
  {
    tag: [t.function(t.variableName), t.function(t.propertyName), t.labelName],
    color: 'color-mix(in srgb, var(--accent) 68%, var(--text))'
  },
  {
    tag: [t.typeName, t.className, t.namespace, t.standard(t.tagName)],
    color: 'var(--priority-medium)'
  },
  { tag: [t.tagName, t.attributeName], color: 'var(--priority-medium)' },
  { tag: [t.attributeValue, t.propertyName], color: 'var(--text-secondary)' },
  { tag: [t.link, t.url], color: 'var(--accent)', textDecoration: 'underline' },
  { tag: [t.meta, t.processingInstruction, t.documentMeta], color: 'var(--text-muted)' },
  { tag: t.quote, color: 'var(--text-secondary)', fontStyle: 'italic' },
  { tag: t.monospace, color: 'var(--text)' },
  { tag: t.invalid, color: 'var(--danger)' }
])

/** Extensions shared by Crepe code blocks and the source-mode editor. */
export const plannaCmExtensions = [plannaCmTheme, syntaxHighlighting(plannaHighlightStyle)]

/** Soft-wrap long code lines so code blocks never show a horizontal scrollbar. */
export const plannaCmLineWrapping = EditorView.lineWrapping
