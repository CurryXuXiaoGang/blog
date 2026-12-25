import type { AuthApi, CallContext } from '@/lib/auth-api'
import type { CookieMutation } from './cookies'
import { createRecordingJar, clearSession, ACCESS_COOKIE } from './cookies'
import { renewIfNeeded, type Coalescer } from './renew'
import { getSessionUser } from './resolve'

export const PROTECTED_PATHS: readonly string[] = ['/account']

// Prefix-match at segment boundary: /account and /account/x are protected, /accountant is not.
export function isProtectedPath(pathname: string): boolean {
  for (const prefix of PROTECTED_PATHS) {
    if (pathname === prefix || pathname.startsWith(prefix + '/')) {
      return true
    }
  }
  return false
}

export type GuardResult =
  | { action: 'continue'; mutations: CookieMutation[]; requestCookieHeader: string }
  | { action: 'redirect'; location: string; mutations: CookieMutation[] }
  | { action: 'unavailable' }

// guardProtected runs the renewal → me pipeline for a protected path.
// Order: renewIfNeeded → (rejected|none) → redirect with delete mutations;
// unavailable → unavailable; renewed|fresh → me: 401 → redirect+delete, network → unavailable,
// success → continue with renewed request cookie header.
export async function guardProtected(
  input: { pathname: string; search: string; cookieHeader: string; nowMs: number },
  deps: { api: AuthApi; ctx: CallContext; secure: boolean; coalesce: Coalescer },
): Promise<GuardResult> {
  const { pathname, search, cookieHeader, nowMs } = input
  const { api, ctx, secure, coalesce } = deps

  const { jar, mutations } = createRecordingJar(cookieHeader)

  const loginLocation = '/login?next=' + encodeURIComponent(pathname + search)

  // Step 1: renew if needed
  const renewal = await renewIfNeeded({ api, jar, ctx, nowMs, secure, coalesce })

  if (renewal.kind === 'none') {
    // No cookies at all
    return { action: 'redirect', location: loginLocation, mutations: [] }
  }

  if (renewal.kind === 'rejected') {
    // Refresh token rejected: clear cookies
    return { action: 'redirect', location: loginLocation, mutations: [...mutations] }
  }

  if (renewal.kind === 'unavailable') {
    // Network / 5xx during renewal: do not log out
    return { action: 'unavailable' }
  }

  // Step 2: call me with the (possibly renewed) access token
  const session = await getSessionUser({ api, jar, ctx })

  if (session.status === 'anonymous') {
    // 401 from me: clear cookies so the browser deletes the stale session.
    clearSession(jar)
    return { action: 'redirect', location: loginLocation, mutations: [...mutations] }
  }

  if (session.status === 'unavailable') {
    return { action: 'unavailable' }
  }

  // Build the request cookie header with the latest access token from the jar
  const newAccessToken = jar.get(ACCESS_COOKIE)
  const requestCookieHeader = buildCookieHeader(cookieHeader, ACCESS_COOKIE, newAccessToken)

  return { action: 'continue', mutations: [...mutations], requestCookieHeader }
}

// Rebuilds the Cookie header, replacing or preserving the named cookie value.
function buildCookieHeader(
  original: string,
  cookieName: string,
  newValue: string | undefined,
): string {
  if (!newValue) return original

  // Parse original cookies and replace the named one
  const parts: string[] = []
  let found = false
  for (const part of original.split(';')) {
    const eqIdx = part.indexOf('=')
    if (eqIdx === -1) continue
    const name = part.slice(0, eqIdx).trim()
    if (name === cookieName) {
      parts.push(`${cookieName}=${newValue}`)
      found = true
    } else {
      parts.push(part.trim())
    }
  }
  if (!found) {
    parts.push(`${cookieName}=${newValue}`)
  }
  return parts.join('; ')
}
