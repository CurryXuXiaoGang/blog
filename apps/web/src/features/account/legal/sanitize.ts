import sanitizeHtml from 'sanitize-html'

export const ALLOWED_TAGS = [
  'h2',
  'h3',
  'p',
  'ul',
  'ol',
  'li',
  'strong',
  'em',
  'br',
  'a',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
] as const

// Default nonTextTags from sanitize-html + title (whose text content must be discarded).
const NON_TEXT_TAGS: string[] = ['style', 'script', 'textarea', 'option', 'noscript', 'title']

export function sanitizeLegalHtml(html: string): string {
  // For complete HTML documents, extract only the body content first.
  const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i)
  const content = bodyMatch ? (bodyMatch[1] ?? '') : html

  const sanitized = sanitizeHtml(content, {
    allowedTags: [...ALLOWED_TAGS],
    allowedAttributes: {
      a: ['href'],
    },
    allowedSchemes: ['http', 'https', 'mailto'],
    nonTextTags: NON_TEXT_TAGS,
    transformTags: {
      h1: 'h2',
    },
  })

  // Wrap each table in a scroll container so wide tables scroll within their own
  // container rather than causing a page-level horizontal scrollbar (design.md §8.4).
  // The wrapper div is added after sanitization so it is not subject to the allowedTags
  // filter; the data-table-scroll attribute is styled by legal-document.module.css.
  return sanitized
    .replace(/<table>/g, '<div data-table-scroll=""><table>')
    .replace(/<\/table>/g, '</table></div>')
}
