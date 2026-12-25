import type { HeaderReader } from './origin'
import { assertSameOrigin } from './origin'

// GET, HEAD, OPTIONS carry no side effects; CSRF protection only applies to state-changing methods
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

export function originGate(
  request: { method: string; headers: HeaderReader },
  siteOrigin: string,
): Response | null {
  if (SAFE_METHODS.has(request.method)) {
    return null
  }
  const check = assertSameOrigin(request.headers, siteOrigin)
  if (!check.ok) {
    return new Response(null, { status: 403 })
  }
  return null
}
