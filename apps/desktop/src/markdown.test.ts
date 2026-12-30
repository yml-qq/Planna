// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import {
  blockShortcut,
  extractOutline,
  escapeHtml,
  htmlToMarkdown,
  markdownWordCount,
  renderInlineMarkdown,
  renderMarkdown,
  sanitizeUrl
} from './markdown'

function toMarkdown(html: string): string {
  const root = document.createElement('div')
  root.innerHTML = html
  return htmlToMarkdown(root)
}

function roundTrip(markdown: string): string {
  return htmlToMarkdown((() => {
    const root = document.createElement('div')
    root.innerHTML = renderMarkdown(markdown)
    return root
  })())
}

describe('markdown rendering', () => {
  it('escapes HTML and rejects unsafe links', () => {
    const html = renderMarkdown('<script>alert(1)</script> [x](javascript:alert(1))')
    expect(html).not.toContain('<script>')
    expect(html).toContain('&lt;script&gt;')
    expect(html).not.toContain('<a ')
    expect(html).not.toContain('href="javascript')
    expect(renderInlineMarkdown('<img src=x onerror=alert(1)>')).toBe(
      '&lt;img src=x onerror=alert(1)&gt;'
    )
    expect(sanitizeUrl('javascript:alert(1)')).toBeNull()
    expect(sanitizeUrl('https://example.com/a')).toBe('https://example.com/a')
    expect(sanitizeUrl('data:image/png;base64,xx', true)).toBeNull()
    expect(sanitizeUrl('#heading')).toBe('#heading')
  })

  it('renders headings, paragraphs, emphasis and inline code', () => {
    expect(renderInlineMarkdown('**bold** and *italic* and ~~gone~~ and `a < b`')).toBe(
      '<strong>bold</strong> and <em>italic</em> and <del>gone</del> and <code>a &lt; b</code>'
    )
    expect(renderMarkdown('# Title\n\nline one\nline two')).toBe(
      '<h1>Title</h1><p>line one<br>line two</p>'
    )
    expect(renderMarkdown('snake_case_name stays intact')).toBe(
      '<p>snake_case_name stays intact</p>'
    )
    expect(renderInlineMarkdown('\\*literal\\*')).toBe('*literal*')
  })

  it('renders links and images with escaped attributes', () => {
    expect(renderInlineMarkdown('[site](https://example.com/?a=1&b=2 "tip")')).toBe(
      '<a href="https://example.com/?a=1&amp;b=2" title="tip" rel="noreferrer noopener">site</a>'
    )
    expect(renderInlineMarkdown('![cat](https://example.com/cat.png)')).toBe(
      '<img src="https://example.com/cat.png" alt="cat">'
    )
  })

  it('renders nested lists, blockquotes, code fences and rules', () => {
    const html = renderMarkdown(
      '- one\n- two\n  - child\n\n1. first\n2. second\n\n> quoted **text**\n\n```ts\nconst a = 1 < 2\n```\n\n---'
    )
    expect(html).toContain('<ul><li>one</li><li>two<ul><li>child</li></ul></li></ul>')
    expect(html).toContain('<ol><li>first</li><li>second</li></ol>')
    expect(html).toContain('<blockquote><p>quoted <strong>text</strong></p></blockquote>')
    expect(html).toContain('<pre><code class="language-ts">const a = 1 &lt; 2</code></pre>')
    expect(html).toContain('<hr>')
  })
})

describe('html to markdown serialization', () => {
  it('round-trips a full document through render and serialize', () => {
    const source = [
      '# Title',
      '',
      'Hello **bold** and *italic* and ~~gone~~ and `code`.',
      '',
      '- one',
      '- two',
      '  - nested',
      '',
      '> quote line',
      '',
      '```ts',
      'const a = 1 < 2',
      '```',
      '',
      '---',
      '',
      '[link](https://example.com) and ![pic](https://example.com/a.png)'
    ].join('\n')
    const markdown = roundTrip(source)
    expect(markdown).toContain('# Title')
    expect(markdown).toContain('**bold**')
    expect(markdown).toContain('*italic*')
    expect(markdown).toContain('~~gone~~')
    expect(markdown).toContain('`code`')
    expect(markdown).toContain('- one')
    expect(markdown).toContain('  - nested')
    expect(markdown).toContain('> quote line')
    expect(markdown).toContain('```ts\nconst a = 1 < 2\n```')
    expect(renderMarkdown(markdown)).toBe(renderMarkdown(source))
  })

  it('serializes editor DOM variants such as div blocks, nbsp and ordered lists', () => {
    expect(toMarkdown('<div>first&nbsp;line</div><div><b>bold</b> and <i>it</i></div>')).toBe(
      'first line\n\n**bold** and *it*'
    )
    expect(toMarkdown('<ol start="3"><li>three</li><li>four</li></ol>')).toBe('3. three\n4. four')
    expect(toMarkdown('<ul><li><p>para</p></li><li>plain</li></ul>')).toBe('- para\n- plain')
    expect(toMarkdown('<p>a<br>b</p>')).toBe('a\nb')
  })

  it('escapes literal markdown characters in text nodes', () => {
    const markdown = toMarkdown('<p>2 * 3 and snake_case and [x]</p>')
    expect(markdown).toBe('2 \\* 3 and snake\\_case and \\[x\\]')
    expect(renderMarkdown(markdown)).toBe('<p>2 * 3 and snake_case and [x]</p>')
  })

  it('keeps code spans with backticks intact', () => {
    const html = renderMarkdown('use `` a`b `` here')
    expect(html).toBe('<p>use <code>a`b</code> here</p>')
    const markdown = toMarkdown('<p>use <code>a`b</code> here</p>')
    expect(renderMarkdown(markdown)).toBe(html)
  })
})

describe('markdown helpers', () => {
  it('counts CJK characters and Latin words for the status bar', () => {
    expect(markdownWordCount('你好 world, hello **markdown**!')).toBe(5)
    expect(markdownWordCount('# 标题\n\n- item one\n- 第二项')).toBe(7)
  })

  it('recognizes block-level markdown shortcuts', () => {
    expect(blockShortcut('# ')).toEqual({ tag: 'h1', rest: '' })
    expect(blockShortcut('### Title')).toEqual({ tag: 'h3', rest: 'Title' })
    expect(blockShortcut('- item')).toEqual({ tag: 'ul', rest: 'item' })
    expect(blockShortcut('12. item')).toEqual({ tag: 'ol', rest: 'item' })
    expect(blockShortcut('> quote')).toEqual({ tag: 'blockquote', rest: 'quote' })
    expect(blockShortcut('```')).toEqual({ tag: 'pre', rest: '' })
    expect(blockShortcut('---')).toEqual({ tag: 'hr', rest: '' })
    expect(blockShortcut('plain')).toBeNull()
  })

  it('escapes html directly', () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe(
      '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;'
    )
  })
})

describe('markdown tables', () => {
  it('renders GFM tables with alignment and inline formatting', () => {
    const html = renderMarkdown(
      [
        '| 名称 | 数量 | 备注 |',
        '| :--- | ---: | :---: |',
        '| 苹果 | 3 | **新鲜** |',
        '| 梨 | 2 | a \\| b |'
      ].join('\n')
    )
    expect(html).toContain('<table><thead><tr>')
    expect(html).toContain('<th style="text-align:left">名称</th>')
    expect(html).toContain('<th style="text-align:right">数量</th>')
    expect(html).toContain('<th style="text-align:center">备注</th>')
    expect(html).toContain('<td style="text-align:center"><strong>新鲜</strong></td>')
    expect(html).toContain('<td style="text-align:center">a | b</td>')
  })

  it('does not treat plain pipe text as a table', () => {
    expect(renderMarkdown('a | b\nc | d')).toBe('<p>a | b<br>c | d</p>')
    expect(renderMarkdown('| only header |')).toBe('<p>| only header |</p>')
  })

  it('round-trips tables and preserves column alignment', () => {
    const source = [
      '| 名称 | 数量 | 备注 |',
      '| :--- | ---: | :---: |',
      '| 苹果 | 3 | **新鲜** |',
      '| 梨 | 2 | a \\| b |'
    ].join('\n')
    const markdown = roundTrip(source)
    expect(markdown).toContain('| :--- | ---: | :---: |')
    expect(markdown).toContain('a \\| b')
    expect(renderMarkdown(markdown)).toBe(renderMarkdown(source))
  })

  it('serializes editor table DOM including line breaks and pipes', () => {
    const markdown = toMarkdown(
      '<table><thead><tr><th>名称</th><th>说明</th></tr></thead><tbody>' +
        '<tr><td>a|b</td><td>line1<br>line2</td></tr>' +
        '<tr><td></td><td>only</td></tr>' +
        '</tbody></table>'
    )
    expect(markdown).toBe(
      '| 名称 | 说明 |\n| --- | --- |\n| a\\|b | line1<br>line2 |\n|  | only |'
    )
    expect(renderMarkdown(markdown)).toContain('<td>a|b</td>')
  })
})

describe('document outline', () => {
  it('extracts heading hierarchy while skipping fenced code', () => {
    const source = [
      '# 标题一',
      '',
      '正文',
      '',
      '## **重点** 与 `code`',
      '',
      '```md',
      '# 代码里的标题',
      '```',
      '',
      '### [链接](https://example.com) 小节',
      '####### 不是标题',
      '   # 缩进标题'
    ].join('\n')
    expect(extractOutline(source)).toEqual([
      { headingIndex: 0, line: 0, level: 1, text: '标题一' },
      { headingIndex: 1, line: 4, level: 2, text: '重点 与 code' },
      { headingIndex: 2, line: 10, level: 3, text: '链接 小节' },
      { headingIndex: 3, line: 12, level: 1, text: '缩进标题' }
    ])
  })

  it('returns an empty outline for documents without headings', () => {
    expect(extractOutline('just text\n- list\n> quote')).toEqual([])
    expect(extractOutline('# ')).toEqual([{ headingIndex: 0, line: 0, level: 1, text: '无标题' }])
  })
})