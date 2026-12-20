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

  return sanitizeHtml(content, {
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
}
