import {
  LanguageDescription,
  LanguageSupport,
  StreamLanguage
} from '@codemirror/language'

const MERMAID_CACHE_LIMIT = 24
const mermaidCache = new Map<string, string>()
let mermaidModule: Promise<typeof import('mermaid')> | null = null
let mermaidRenderCounter = 0

/** A no-op language so Mermaid appears in the code block language picker. */
export const mermaidLanguage = LanguageDescription.of({
  name: 'Mermaid',
  alias: ['mermaid', 'mmd'],
  extensions: ['mmd', 'mermaid'],
  load: async () =>
    new LanguageSupport(
      StreamLanguage.define({
        name: 'mermaid',
        token(stream) {
          stream.skipToEnd()
          return null
        }
      })
    )
})

function escapePreviewText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function loadMermaid(): Promise<typeof import('mermaid')> {
  if (!mermaidModule) {
    mermaidModule = import('mermaid').then((module) => {
      module.default.initialize({
        startOnLoad: false,
        securityLevel: 'strict'
      })
      return module
    })
  }
  return mermaidModule
}

function cacheMermaid(code: string, svg: string): void {
  if (mermaidCache.size >= MERMAID_CACHE_LIMIT) {
    const oldest = mermaidCache.keys().next().value
    if (oldest !== undefined) mermaidCache.delete(oldest)
  }
  mermaidCache.set(code, svg)
}

async function renderMermaidPreview(
  code: string,
  applyPreview: (value: null | string | HTMLElement) => void
): Promise<void> {
  const request = ++mermaidRenderCounter
  try {
    const module = await loadMermaid()
    const id = `planna-mermaid-${request}`
    const result = await module.default.render(id, code)
    cacheMermaid(code, result.svg)
    applyPreview(result.svg)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    applyPreview(
      `<div class="mermaid-error">Mermaid 渲染失败：${escapePreviewText(message)}</div>`
    )
  }
}

/** Crepe code-block preview hook; Mermaid loads lazily only when needed. */
export function renderCodePreview(
  language: string,
  content: string,
  applyPreview: (value: null | string | HTMLElement) => void
): void | null | string | HTMLElement {
  if (language.trim().toLowerCase() !== 'mermaid') return null
  const code = content.trim()
  if (!code) return null
  const cached = mermaidCache.get(code)
  if (cached) return cached
  void renderMermaidPreview(code, applyPreview)
  return undefined
}
