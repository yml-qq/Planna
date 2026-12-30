/**
 * Markdown helpers used by light notes (outline extraction and word count), plus the
 * legacy safe renderer/serializer kept for tests and non-editor preview utilities. The
 * note editor itself is Milkdown Crepe (see features/notes/MarkdownEditor.vue).
 * Rendering never passes through raw HTML: every text/attribute is escaped and URLs are
 * restricted to safe schemes, so stored notes cannot inject markup.
 */

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
}

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char] ?? char)
}

/** Allows only explicit, harmless URL schemes (or in-document anchors). */
export function sanitizeUrl(raw: string, image = false): string | null {
  const value = raw.trim()
  if (value === '') return null
  if (/^(https?:\/\/|mailto:|tel:)/i.test(value)) return value
  if (!image && value.startsWith('#')) return value
  if (value.startsWith('/') && !value.startsWith('//')) return value
  return null
}

const IMAGE_RE = /^!\[((?:\\.|[^\]\\])*)\]\(\s*<?([^\s)>]+)>?(?:\s+"([^"]*)")?\s*\)/
const LINK_RE = /^\[((?:\\.|[^\]\\])*)\]\(\s*<?([^\s)>]+)>?(?:\s+"([^"]*)")?\s*\)/
const LINK_DEST_RE = /^[^\s()<>]+$/

function formatDestination(url: string): string {
  return LINK_DEST_RE.test(url) ? url : `<${url}>`
}

function unescapeLabel(value: string): string {
  return value.replace(/\\([\\`*_{}\[\]()#+\-.!~>|])/g, '$1')
}

function findClosing(text: string, from: number, mark: string, underscore: boolean): number {
  let index = from
  while (index < text.length) {
    index = text.indexOf(mark, index)
    if (index === -1) return -1
    if (text[index - 1] === '\\') {
      index += mark.length
      continue
    }
    const before = text[index - 1] ?? ''
    const after = text[index + mark.length] ?? ''
    if (/\s/.test(before)) {
      index += mark.length
      continue
    }
    if (mark === '*') {
      if (text[index - 2] === '*' || text[index + 1] === '*') {
        index += 1
        continue
      }
    } else if (mark === '**') {
      if (text[index - 2] === '*' && text[index + 2] !== '*') {
        // A run of three stars: not a clean strong closer.
        index += 2
        continue
      }
    }
    if (underscore && (/[A-Za-z0-9]/.test(before) || /[A-Za-z0-9]/.test(after))) {
      index += mark.length
      continue
    }
    if (after === '') return index
    if (after === mark[0]) {
      index += mark.length
      continue
    }
    return index
  }
  return -1
}

function renderInlineInto(source: string, allowLinks: boolean): string {
  let out = ''
  let index = 0
  const text = source
  while (index < text.length) {
    const char = text[index]!
    if (char === '\\' && index + 1 < text.length) {
      const next = text[index + 1]!
      if ('\\`*_{}[]()#+-.!~>|'.includes(next)) {
        out += escapeHtml(next)
        index += 2
        continue
      }
    }
    if (char === '`') {
      let run = 1
      while (text[index + run] === '`') run += 1
      const fence = '`'.repeat(run)
      const end = text.indexOf(fence, index + run)
      if (end !== -1 && !text.slice(index + run, end).includes('\n')) {
        let code = text.slice(index + run, end)
        if (
          code.length > 1 &&
          code.startsWith(' ') &&
          code.endsWith(' ') &&
          code.trim().length > 0
        ) {
          code = code.slice(1, -1)
        }
        out += `<code>${escapeHtml(code)}</code>`
        index = end + run
        continue
      }
      out += fence
      index += run
      continue
    }
    if (char === '!' && text[index + 1] === '[' && allowLinks) {
      const match = IMAGE_RE.exec(text.slice(index))
      if (match) {
        const url = sanitizeUrl(match[2]!, true)
        if (url) {
          const alt = escapeHtml(unescapeLabel(match[1]!))
          const title = match[3] ? ` title="${escapeHtml(match[3])}"` : ''
          out += `<img src="${escapeHtml(url)}" alt="${alt}"${title}>`
          index += match[0].length
          continue
        }
      }
    }
    if (char === '[' && allowLinks) {
      const match = LINK_RE.exec(text.slice(index))
      if (match) {
        const url = sanitizeUrl(match[2]!, false)
        if (url) {
          const label = renderInlineInto(unescapeLabel(match[1]!), false)
          const title = match[3] ? ` title="${escapeHtml(match[3])}"` : ''
          out += `<a href="${escapeHtml(url)}"${title} rel="noreferrer noopener">${label}</a>`
          index += match[0].length
          continue
        }
      }
    }
    if (char === '*' || char === '_') {
      const isDouble = text[index + 1] === char
      const mark = isDouble ? char + char : char
      const afterOpen = text[index + mark.length] ?? ''
      const validOpen =
        afterOpen !== '' &&
        !/\s/.test(afterOpen) &&
        !(isDouble && afterOpen === char) &&
        (char !== '_' || index === 0 || !/[A-Za-z0-9]/.test(text[index - 1]!))
      if (validOpen) {
        const close = findClosing(text, index + mark.length, mark, char === '_')
        if (close > index + mark.length) {
          const inner = text.slice(index + mark.length, close)
          if (!/\s$/.test(inner)) {
            const rendered = renderInlineInto(inner, allowLinks)
            out += isDouble ? `<strong>${rendered}</strong>` : `<em>${rendered}</em>`
            index = close + mark.length
            continue
          }
        }
      }
      out += escapeHtml(mark)
      index += mark.length
      continue
    }
    if (char === '~' && text[index + 1] === '~') {
      const afterOpen = text[index + 2] ?? ''
      if (afterOpen !== '' && !/\s/.test(afterOpen)) {
        const close = text.indexOf('~~', index + 2)
        if (close > index + 2 && !/\s/.test(text[close - 1] ?? '')) {
          out += `<del>${renderInlineInto(text.slice(index + 2, close), allowLinks)}</del>`
          index = close + 2
          continue
        }
      }
      out += '~~'
      index += 2
      continue
    }
    out += escapeHtml(char)
    index += 1
  }
  return out
}

export function renderInlineMarkdown(source: string): string {
  return renderInlineInto(source, true)
}

interface ListItemMatch {
  indent: number
  ordered: boolean
  text: string
}

function matchListItem(line: string): ListItemMatch | null {
  const match = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(line)
  if (!match) return null
  return {
    indent: (match[1] ?? '').replace(/\t/g, '  ').length,
    ordered: /\d/.test(match[2] ?? ''),
    text: match[3] ?? ''
  }
}

function isFence(line: string): RegExpExecArray | null {
  return /^ {0,3}(`{3,}|~{3,})\s*([\w+-]*)\s*$/.exec(line)
}

function isHr(line: string): boolean {
  return /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line)
}

function isHeading(line: string): RegExpExecArray | null {
  return /^ {0,3}(#{1,6})\s+(.*?)(?:\s+#+\s*)?$/.exec(line)
}

function isQuote(line: string): boolean {
  return /^ {0,3}>\s?/.test(line)
}

function splitTableRow(line: string): string[] {
  let trimmed = line.trim()
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1)
  if (trimmed.endsWith('|') && !trimmed.endsWith('\\|')) trimmed = trimmed.slice(0, -1)
  const cells: string[] = []
  let current = ''
  let escaped = false
  for (const char of trimmed) {
    if (escaped) {
      current += char
      escaped = false
      continue
    }
    if (char === '\\') {
      current += char
      escaped = true
      continue
    }
    if (char === '|') {
      cells.push(current.trim())
      current = ''
      continue
    }
    current += char
  }
  cells.push(current.trim())
  return cells
}

const TABLE_DELIMITER_CELL = /^:?-{3,}:?$/

function parseTableDelimiter(line: string): Array<'left' | 'right' | 'center' | null> | null {
  if (!line.includes('-') || !line.includes('|')) return null
  const cells = splitTableRow(line)
  if (cells.length === 0) return null
  const aligns: Array<'left' | 'right' | 'center' | null> = []
  for (const cell of cells) {
    const trimmed = cell.trim()
    if (!TABLE_DELIMITER_CELL.test(trimmed)) return null
    const left = trimmed.startsWith(':')
    const right = trimmed.endsWith(':')
    aligns.push(left && right ? 'center' : left ? 'left' : right ? 'right' : null)
  }
  return aligns
}

function isTableStart(lines: readonly string[], index: number): boolean {
  const header = lines[index]
  const delimiter = lines[index + 1]
  if (!header || !delimiter || !header.includes('|')) return false
  const aligns = parseTableDelimiter(delimiter)
  if (!aligns) return false
  const headerCells = splitTableRow(header)
  return aligns.length > 0 && headerCells.length === aligns.length
}

function parseTable(lines: readonly string[], start: number): { html: string; next: number } {
  const headerCells = splitTableRow(lines[start] ?? '')
  const aligns = parseTableDelimiter(lines[start + 1] ?? '') ?? []
  const cellHtml = (tag: 'th' | 'td', text: string, column: number): string => {
    const align = aligns[column] ?? null
    const style = align ? ` style="text-align:${align}"` : ''
    return `<${tag}${style}>${renderInlineMarkdown(text)}</${tag}>`
  }
  const rows: string[] = []
  let index = start + 2
  while (index < lines.length) {
    const line = lines[index] ?? ''
    if (line.trim() === '' || !line.includes('|')) break
    const cells = splitTableRow(line)
    const padded = Array.from({ length: headerCells.length }, (_, column) => cells[column] ?? '')
    rows.push(`<tr>${padded.map((cell, column) => cellHtml('td', cell, column)).join('')}</tr>`)
    index += 1
  }
  const head = `<tr>${headerCells.map((cell, column) => cellHtml('th', cell, column)).join('')}</tr>`
  return {
    html: `<table><thead>${head}</thead><tbody>${rows.join('')}</tbody></table>`,
    next: index
  }
}

export interface OutlineEntry {
  /** Zero-based order among rendered h1-h6 elements. */
  headingIndex: number
  /** Zero-based source line in the Markdown document. */
  line: number
  level: number
  text: string
}

function outlineText(raw: string): string {
  const plain = raw
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(\*|_)(.*?)\1/g, '$2')
    .replace(/~~(.*?)~~/g, '$1')
    .replace(/\\([\\`*_{}\[\]()#+\-.!~>|])/g, '$1')
    .trim()
  return plain === '' ? '无标题' : plain
}

/** Extracts ATX headings outside fenced code blocks for the live outline panel. */
export function extractOutline(source: string): OutlineEntry[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n')
  const entries: OutlineEntry[] = []
  let fenceChar = ''
  let fenceLength = 0
  let inFence = false
  let headingIndex = 0
  lines.forEach((line, index) => {
    if (!inFence) {
      const open = /^ {0,3}(`{3,}|~{3,})/.exec(line)
      if (open) {
        inFence = true
        fenceChar = open[1]![0] ?? '`'
        fenceLength = open[1]!.length
        return
      }
    } else {
      const trimmed = line.trim()
      if (
        trimmed.length >= fenceLength &&
        trimmed.split('').every((char) => char === fenceChar)
      ) {
        inFence = false
      }
      return
    }
    const match = /^ {0,3}(#{1,6})\s+(.*?)(?:\s+#+\s*)?$/.exec(line)
    if (match) {
      entries.push({
        headingIndex: headingIndex++,
        line: index,
        level: match[1]!.length,
        text: outlineText(match[2] ?? '')
      })
    }
  })
  return entries
}

function isBlockStart(lines: readonly string[], index: number): boolean {
  const line = lines[index] ?? ''
  if (line.trim() === '') return true
  return isFence(line) !== null || isHeading(line) !== null || isHr(line) || isQuote(line) ||
    matchListItem(line) !== null || isTableStart(lines, index)
}

function parseList(lines: readonly string[], start: number): { html: string; next: number } {
  const first = matchListItem(lines[start]!)!
  const ordered = first.ordered
  const baseIndent = first.indent
  const items: string[] = []
  let index = start
  while (index < lines.length) {
    const line = lines[index]!
    if (line.trim() === '') {
      let lookahead = index + 1
      while (lookahead < lines.length && lines[lookahead]!.trim() === '') lookahead += 1
      const nextItem = lookahead < lines.length ? matchListItem(lines[lookahead]!) : null
      if (nextItem && nextItem.indent === baseIndent && nextItem.ordered === ordered) {
        index = lookahead
        continue
      }
      break
    }
    const item = matchListItem(line)
    if (!item) {
      const indent = line.length - line.trimStart().length
      if (indent > baseIndent && items.length > 0) {
        const rendered = renderInlineMarkdown(line.trim())
        items[items.length - 1] = items[items.length - 1]!.replace(
          /<\/li>$/,
          `<br>${rendered}</li>`
        )
        index += 1
        continue
      }
      break
    }
    if (item.indent < baseIndent) break
    if (item.indent > baseIndent) break
    if (item.ordered !== ordered) break
    let contentHtml = renderInlineMarkdown(item.text)
    let nested = ''
    index += 1
    while (index < lines.length) {
      const look = lines[index]!
      if (look.trim() === '') break
      const sub = matchListItem(look)
      if (sub) {
        if (sub.indent > baseIndent) {
          const parsed = parseList(lines, index)
          nested += parsed.html
          index = parsed.next
          continue
        }
        break
      }
      const indent = look.length - look.trimStart().length
      if (indent > baseIndent) {
        contentHtml += `<br>${renderInlineMarkdown(look.trim())}`
        index += 1
        continue
      }
      break
    }
    items.push(`<li>${contentHtml}${nested}</li>`)
  }
  const tag = ordered ? 'ol' : 'ul'
  return { html: `<${tag}>${items.join('')}</${tag}>`, next: index }
}

function parseBlocks(lines: readonly string[]): string[] {
  const blocks: string[] = []
  let index = 0
  while (index < lines.length) {
    const line = lines[index]!
    if (line.trim() === '') {
      index += 1
      continue
    }
    const fence = isFence(line)
    if (fence) {
      const marker = fence[1]!
      const fenceChar = marker[0]!
      const fenceLength = marker.length
      const language = fence[2] ?? ''
      const code: string[] = []
      index += 1
      while (index < lines.length) {
        const closing = lines[index]!.trim()
        if (
          closing.length >= fenceLength &&
          closing.split('').every((char) => char === fenceChar)
        ) {
          index += 1
          break
        }
        code.push(lines[index]!)
        index += 1
      }
      const langClass = language ? ` class="language-${escapeHtml(language)}"` : ''
      blocks.push(`<pre><code${langClass}>${escapeHtml(code.join('\n'))}</code></pre>`)
      continue
    }
    const quote = isQuote(line)
    if (quote) {
      const inner: string[] = []
      while (index < lines.length) {
        const current = lines[index]!
        if (!isQuote(current)) break
        inner.push(current.replace(/^ {0,3}>\s?/, ''))
        index += 1
      }
      blocks.push(`<blockquote>${parseBlocks(inner).join('')}</blockquote>`)
      continue
    }
    const heading = isHeading(line)
    if (heading) {
      const level = heading[1]!.length
      blocks.push(`<h${level}>${renderInlineMarkdown(heading[2] ?? '')}</h${level}>`)
      index += 1
      continue
    }
    if (isHr(line)) {
      blocks.push('<hr>')
      index += 1
      continue
    }
    if (matchListItem(line)) {
      const parsed = parseList(lines, index)
      blocks.push(parsed.html)
      index = parsed.next
      continue
    }
    if (isTableStart(lines, index)) {
      const parsed = parseTable(lines, index)
      blocks.push(parsed.html)
      index = parsed.next
      continue
    }
    const paragraph: string[] = []
    while (index < lines.length) {
      const current = lines[index]!
      if (paragraph.length > 0 && isBlockStart(lines, index)) break
      if (current.trim() === '') break
      paragraph.push(current)
      index += 1
    }
    if (paragraph.length > 0) {
      blocks.push(`<p>${paragraph.map((entry) => renderInlineMarkdown(entry)).join('<br>')}</p>`)
    }
  }
  return blocks
}

/** Converts Markdown into a safe HTML fragment (never emits raw HTML from the source). */
export function renderMarkdown(source: string): string {
  const lines = source.replace(/\r\n?/g, '\n').split('\n')
  return parseBlocks(lines).join('')
}

/* ------------------------------------------------------------------ */
/* HTML -> Markdown                                                    */
/* ------------------------------------------------------------------ */

function escapeMarkdownText(value: string): string {
  return value
    .replace(/\u00a0/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/`/g, '\\`')
    .replace(/\*/g, '\\*')
    .replace(/_/g, '\\_')
    .replace(/~/g, '\\~')
    .replace(/\[/g, '\\[')
    .replace(/\]/g, '\\]')
}

function wrapInline(marker: string, inner: string): string {
  if (inner === '') return ''
  return `${marker}${inner}${marker}`
}

function serializeInlineNode(node: Node): string {
  if (node.nodeType === 3) return escapeMarkdownText(node.textContent ?? '')
  if (node.nodeType !== 1) return ''
  const element = node as HTMLElement
  switch (element.tagName) {
    case 'BR':
      return '\n'
    case 'STRONG':
    case 'B':
      return wrapInline('**', serializeInlineChildren(element))
    case 'EM':
    case 'I':
      return wrapInline('*', serializeInlineChildren(element))
    case 'DEL':
    case 'S':
    case 'STRIKE':
      return wrapInline('~~', serializeInlineChildren(element))
    case 'CODE': {
      const code = element.textContent ?? ''
      if (code === '') return ''
      let run = 1
      const matches = code.match(/`+/g) ?? []
      for (const match of matches) run = Math.max(run, match.length + 1)
      const fence = '`'.repeat(run)
      const pad = code.startsWith('`') || code.endsWith('`') || code.startsWith(' ') || code.endsWith(' ') ? ' ' : ''
      return `${fence}${pad}${code}${pad}${fence}`
    }
    case 'A': {
      const text = serializeInlineChildren(element) || escapeMarkdownText(element.textContent ?? '')
      const href = sanitizeUrl(element.getAttribute('href') ?? '')
      if (!href) return text
      return `[${text}](${formatDestination(href)})`
    }
    case 'IMG': {
      const src = sanitizeUrl(element.getAttribute('src') ?? '', true)
      if (!src) return ''
      const alt = (element.getAttribute('alt') ?? '').replace(/[\[\]]/g, '')
      return `![${alt}](${formatDestination(src)})`
    }
    default:
      return serializeInlineChildren(element)
  }
}

function serializeInlineChildren(parent: Node): string {
  let out = ''
  for (const child of Array.from(parent.childNodes)) out += serializeInlineNode(child)
  return out
}

function serializeInline(parent: Node): string {
  return serializeInlineChildren(parent).replace(/\n+$/g, '')
}

function hasBlockChildren(element: HTMLElement): boolean {
  return Array.from(element.children).some(
    (child) => child.matches('h1,h2,h3,h4,h5,h6,p,div,blockquote,ul,ol,pre,hr,table')
  )
}

function serializePre(element: HTMLElement): string {
  const codeElement = element.querySelector('code') ?? element
  const text = (codeElement.textContent ?? '').replace(/\n$/, '')
  const className = `${element.className} ${codeElement.className}`
  const lang = /(?:^|\s)language-([\w+-]+)/.exec(className)?.[1] ?? ''
  let fenceLength = 3
  for (const match of text.match(/`+/g) ?? []) fenceLength = Math.max(fenceLength, match.length + 1)
  const fence = '`'.repeat(fenceLength)
  return `${fence}${lang}\n${text}\n${fence}`
}

function serializeList(element: HTMLElement, depth: number): string {
  const ordered = element.tagName === 'OL'
  const startRaw = Number(element.getAttribute('start') ?? '1')
  const start = Number.isFinite(startRaw) && startRaw > 0 ? startRaw : 1
  const indent = '  '.repeat(depth)
  const lines: string[] = []
  const items = Array.from(element.children).filter((child) => child.tagName === 'LI')
  items.forEach((li, index) => {
    const marker = ordered ? `${start + index}. ` : '- '
    let text = ''
    const nested: string[] = []
    for (const child of Array.from(li.childNodes)) {
      if (child.nodeType === 1) {
        const tag = (child as HTMLElement).tagName
        if (tag === 'UL' || tag === 'OL') {
          nested.push(serializeList(child as HTMLElement, depth + 1))
          continue
        }
        if (tag === 'P' || tag === 'DIV') {
          const part = serializeInline(child).trim()
          if (part) text += (text ? '\n' : '') + part
          continue
        }
      }
      text += serializeInlineNode(child)
    }
    text = text.trim()
    const contentLines = text.split('\n')
    const first = `${indent}${marker}${contentLines[0] ?? ''}`
    const rest = contentLines.slice(1).map((line) => `${indent}  ${line}`)
    lines.push([first, ...rest].join('\n'))
    for (const group of nested) lines.push(group)
  })
  return lines.join('\n')
}

function escapeTablePipe(text: string): string {
  return text.replace(/(?<!\\)\|/g, '\\|')
}

function serializeTable(element: HTMLElement): string {
  const headRow = element.querySelector('thead tr') ?? element.querySelector('tr')
  if (!headRow) return ''
  const allRows = Array.from(element.querySelectorAll('tr'))
  const bodyRows = allRows.filter((row) => row !== headRow)
  const readCells = (row: Element): Element[] =>
    Array.from(row.children).filter((cell) => /^(TH|TD)$/.test(cell.tagName))
  const headerCells = readCells(headRow)
  const columnCount = Math.max(
    headerCells.length,
    ...bodyRows.map((row) => readCells(row).length),
    1
  )
  const alignmentOf = (cell: Element | undefined): 'left' | 'right' | 'center' | null => {
    if (!cell) return null
    const style = (cell as HTMLElement).style?.textAlign?.toLowerCase() ?? ''
    const attr = (cell.getAttribute('align') ?? '').toLowerCase()
    const value = style || attr
    return value === 'left' || value === 'right' || value === 'center' ? value : null
  }
  const cellText = (cell: Element | undefined): string => {
    if (!cell) return ''
    return escapeTablePipe(
      serializeInline(cell).trim().replace(/\s*\n\s*/g, '<br>')
    )
  }
  const paddedHeader = Array.from({ length: columnCount }, (_, index) => headerCells[index])
  const lines = [
    `| ${paddedHeader.map((cell) => cellText(cell)).join(' | ')} |`,
    `| ${paddedHeader
      .map((cell) => {
        const align = alignmentOf(cell)
        return align === 'center' ? ':---:' : align === 'left' ? ':---' : align === 'right' ? '---:' : '---'
      })
      .join(' | ')} |`
  ]
  for (const row of bodyRows) {
    const cells = readCells(row)
    const padded = Array.from({ length: columnCount }, (_, index) => cells[index])
    lines.push(`| ${padded.map((cell) => cellText(cell)).join(' | ')} |`)
  }
  return lines.join('\n')
}

function serializeBlocks(parent: Node): string[] {
  const blocks: string[] = []
  let inlineBuffer = ''
  const flushInline = (): void => {
    const value = inlineBuffer.replace(/\u00a0/g, ' ').trim()
    if (value !== '') blocks.push(value)
    inlineBuffer = ''
  }
  for (const node of Array.from(parent.childNodes)) {
    if (node.nodeType === 3) {
      const text = (node.textContent ?? '').replace(/\u00a0/g, ' ')
      if (text.trim() !== '' || inlineBuffer !== '') inlineBuffer += escapeMarkdownText(text)
      continue
    }
    if (node.nodeType !== 1) continue
    const element = node as HTMLElement
    const tag = element.tagName
    if (/^H[1-6]$/.test(tag)) {
      flushInline()
      const level = Number(tag.slice(1))
      const content = serializeInline(element).trim()
      if (content) blocks.push(`${'#'.repeat(level)} ${content}`)
      continue
    }
    if (tag === 'P') {
      flushInline()
      const content = serializeInline(element).trim()
      if (content) blocks.push(content)
      continue
    }
    if (tag === 'DIV') {
      flushInline()
      if (hasBlockChildren(element)) {
        blocks.push(...serializeBlocks(element))
      } else {
        const content = serializeInline(element).trim()
        if (content) blocks.push(content)
      }
      continue
    }
    if (tag === 'BLOCKQUOTE') {
      flushInline()
      const inner = serializeBlocks(element).join('\n\n')
      if (inner.trim() !== '') {
        blocks.push(
          inner
            .split('\n')
            .map((line) => (line === '' ? '>' : `> ${line}`))
            .join('\n')
        )
      }
      continue
    }
    if (tag === 'UL' || tag === 'OL') {
      flushInline()
      const content = serializeList(element, 0)
      if (content) blocks.push(content)
      continue
    }
    if (tag === 'PRE') {
      flushInline()
      blocks.push(serializePre(element))
      continue
    }
    if (tag === 'HR') {
      flushInline()
      blocks.push('---')
      continue
    }
    if (tag === 'IMG') {
      flushInline()
      const image = serializeInlineNode(element)
      if (image) blocks.push(image)
      continue
    }
    if (tag === 'TABLE') {
      flushInline()
      const content = serializeTable(element)
      if (content) blocks.push(content)
      continue
    }
    inlineBuffer += serializeInlineNode(element)
  }
  flushInline()
  return blocks
}

/** Serializes the editable DOM of the rich editor back into Markdown source. */
export function htmlToMarkdown(root: Node): string {
  return serializeBlocks(root)
    .join('\n\n')
    .replace(/[ \t]+\n/g, '\n')
    .trim()
}

/** Rough editor word count: CJK characters + Latin/number words. */
export function markdownWordCount(source: string): number {
  const plain = source
    .replace(/```[\s\S]*?(?:```|$)/g, (block) => block.replace(/```[\w+-]*/g, ' '))
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_`~\-[\]()!|]/g, ' ')
  const cjk = plain.match(/[\u3400-\u4dbf\u4e00-\u9fff]/g)?.length ?? 0
  const latin = plain
    .replace(/[\u3400-\u4dbf\u4e00-\u9fff]/g, ' ')
    .match(/[A-Za-z0-9]+/g)?.length ?? 0
  return cjk + latin
}

/** Finds the Markdown shortcut result for a text prefix typed at the start of a block. */
export function blockShortcut(text: string): { tag: string; rest: string } | null {
  const heading = /^(#{1,6})\s(.*)$/.exec(text)
  if (heading) return { tag: `h${heading[1]!.length}`, rest: heading[2] ?? '' }
  const quote = /^>\s(.*)$/.exec(text)
  if (quote) return { tag: 'blockquote', rest: quote[1] ?? '' }
  if (/^[-*+]\s(.*)$/.test(text)) return { tag: 'ul', rest: text.slice(2) }
  if (/^\d+[.)]\s(.*)$/.test(text)) return { tag: 'ol', rest: text.replace(/^\d+[.)]\s/, '') }
  if (/^(```|~~~)\s?$/.test(text)) return { tag: 'pre', rest: '' }
  if (/^(---|\*\*\*|___)$/.test(text)) return { tag: 'hr', rest: '' }
  return null
}

/** Matches a closed inline marker pair at the end of a block for live formatting. */
export function inlineShortcut(text: string): { markdown: string } | null {
  if (/(?:\*\*|__|~~|`|\*)[^*_~`\n]+(?:\*\*|__|~~|`|\*)$/.test(text)) {
    return { markdown: text }
  }
  return null
}

