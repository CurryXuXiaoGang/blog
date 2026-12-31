import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { renderMarkdown } from './index'
import samples from './searchText.samples.json'

vi.mock('next/navigation', () => ({ usePathname: () => '/posts/a/' }))

/** The other tags may start a new line, so the words around them stay apart. */
const WITHIN_A_LINE =
  /^(A|B|CODE|DEL|EM|I|INS|KBD|Q|RP|RT|RUBY|S|SAMP|SPAN|STRIKE|STRONG|SUB|SUP|TT|VAR)$/

/**
 * What the author's text looks like on the page: image descriptions included, and without the
 * words the site adds (the footnote heading and its way back, the head of a code block).
 */
function pageText(node: Node): string {
  if (node instanceof Text) return node.data
  if (!(node instanceof HTMLElement)) return ''
  if (node instanceof HTMLImageElement) return ` ${node.alt} `
  if (node.id === 'user-content-footnote-label' || 'footnoteBackref' in node.dataset) return ''
  const code = Array.from(node.children).find((child) => child.tagName === 'PRE')
  const shown = code ? [code] : Array.from(node.childNodes)
  const text = shown.map(pageText).join('')
  return WITHIN_A_LINE.test(node.tagName) ? text : ` ${text} `
}

/**
 * apps/api/tests/unit/test_search_parity.py checks the same file against the text that search
 * uses. When this fails because the renderer changed on purpose, update `page` in the file; the
 * other test then says whether search has to follow.
 */
describe('按读者看到的文字匹配', () => {
  it.each(samples)('站点显示的文字：$name', async ({ body, page }) => {
    const { content } = await renderMarkdown(body)
    const { container } = render(<div>{content}</div>)
    expect(pageText(container).replace(/\s+/g, ' ').trim()).toBe(page)
  })
})
