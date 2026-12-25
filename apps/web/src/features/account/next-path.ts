/**
 * Sanitize and validate a redirect destination path.
 *
 * Valid path: starts with "/" but NOT "//" or "/\", contains no control
 * characters (U+0000–U+001F, U+007F), length ≤ 512. Everything else falls
 * back to "/".
 */
export function sanitizeNextPath(raw: unknown): string {
  if (typeof raw !== 'string' || !raw) return '/'

  // Control characters: U+0000–U+001F and U+007F
  if (/[\x00-\x1f\x7f]/.test(raw)) return '/'

  // Must start with "/" and the second character must not be "/" or "\"
  if (!raw.startsWith('/')) return '/'
  if (raw.length > 1 && (raw[1] === '/' || raw[1] === '\\')) return '/'

  // Length limit
  if (raw.length > 512) return '/'

  return raw
}

export function resetLoginPath(next?: string): string {
  const clean = sanitizeNextPath(next)
  if (clean === '/') return '/login?reset=1'
  return `/login?reset=1&next=${encodeURIComponent(clean)}`
}
