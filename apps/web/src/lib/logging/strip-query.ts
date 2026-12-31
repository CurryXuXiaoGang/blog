// Next logs these two itself, with the whole address of the request.
const NEXT_MARKERS = ['Failed to proxy ', 'Failed to handle request for ']

const SEARCH = ['/api/v1/search', '/search']
// An escaped ASCII character, its percent sign escaped any number of times (%2F, %252F).
const ESCAPED = /%(?:25)*([0-7][0-9a-f])/gi

/**
 * The address without its query string, and of one below a search address only that address: what
 * someone typed there by hand may be the words they were looking for. The backend has the same
 * rule in apps/api/app/core/logging.py.
 */
function loggable(address: string): string {
  const kept = address.replace(/\?.*$/s, '')
  const origin = /^https?:\/\/[^/]*/i.exec(kept)?.[0] ?? ''
  const path = kept
    .slice(origin.length)
    .replace(ESCAPED, (_, code: string) => String.fromCharCode(parseInt(code, 16)))

  const above: string[] = []
  for (const part of path.split(/[/\\?#]+/)) {
    if (part === '' || part === '.') continue
    // At most the three parts of the longer one, so that a long address stays cheap.
    const search = SEARCH.find((known) => above.length <= 3 && known === `/${above.join('/')}`)
    if (search !== undefined) return origin + search
    if (part === '..') above.pop()
    else above.push(part.toLowerCase())
  }
  return kept
}

/** Keeps query strings and the words of a search out of the site's logs. */
export function stripQuery(arg: unknown): unknown {
  if (typeof arg !== 'string') return arg
  // Not only at the start: Next's logger glues its icon onto the front of the message.
  const marker = NEXT_MARKERS.find((text) => arg.includes(text))
  if (marker === undefined) return arg
  const start = arg.indexOf(marker) + marker.length
  return arg.slice(0, start) + loggable(arg.slice(start))
}
