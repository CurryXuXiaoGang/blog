import type { AuthTokens } from '@/lib/auth-api'

export const ACCESS_COOKIE = 'cx_access_token'
export const REFRESH_COOKIE = 'cx_refresh_token'

export type CookieOptions = {
  httpOnly: true
  sameSite: 'lax'
  secure: boolean
  path: '/'
  maxAge: number
}

export type CookieJar = {
  get(name: string): string | undefined
  set(name: string, value: string, options: CookieOptions): void
  delete(name: string): void
}

export type CookieMutation =
  { name: string; value: string; options: CookieOptions } | { name: string; delete: true }

// Only decodes the payload; never verifies the signature
export function jwtExp(token: string): number | null {
  const parts = token.split('.')
  if (parts.length !== 3) return null
  const segment = parts[1]
  if (!segment) return null
  try {
    // Convert base64url to standard base64 and add padding
    const base64 = segment.replace(/-/g, '+').replace(/_/g, '/')
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4)
    const json = atob(padded)
    const payload = JSON.parse(json) as unknown
    if (typeof payload !== 'object' || payload === null) return null
    const exp = (payload as Record<string, unknown>)['exp']
    if (typeof exp !== 'number') return null
    return exp
  } catch {
    return null
  }
}

// maxAge = exp - now (seconds, floor); returns null when expired or token is unparseable
export function cookieOptionsFor(
  token: string,
  nowMs: number,
  secure: boolean,
): CookieOptions | null {
  const exp = jwtExp(token)
  if (exp === null) return null
  const maxAge = Math.floor(exp - nowMs / 1000)
  if (maxAge <= 0) return null
  return { httpOnly: true, sameSite: 'lax', secure, path: '/', maxAge }
}

// Expired tokens are not written; instead the existing cookie is deleted
export function writeSession(
  jar: CookieJar,
  tokens: AuthTokens,
  env: { nowMs: number; secure: boolean },
): void {
  const { nowMs, secure } = env

  const accessOpts = cookieOptionsFor(tokens.accessToken, nowMs, secure)
  if (accessOpts) {
    jar.set(ACCESS_COOKIE, tokens.accessToken, accessOpts)
  } else {
    jar.delete(ACCESS_COOKIE)
  }

  const refreshOpts = cookieOptionsFor(tokens.refreshToken, nowMs, secure)
  if (refreshOpts) {
    jar.set(REFRESH_COOKIE, tokens.refreshToken, refreshOpts)
  } else {
    jar.delete(REFRESH_COOKIE)
  }
}

export function clearSession(jar: CookieJar): void {
  jar.delete(ACCESS_COOKIE)
  jar.delete(REFRESH_COOKIE)
}

// Parses the Cookie request header; set/delete only record to mutations (not sent anywhere).
// get reflects earlier set/delete on the same jar via an overlay map.
export function createRecordingJar(cookieHeader: string): {
  jar: CookieJar
  mutations: CookieMutation[]
} {
  const initial = new Map<string, string>()
  if (cookieHeader) {
    for (const part of cookieHeader.split(';')) {
      const eqIdx = part.indexOf('=')
      if (eqIdx === -1) continue
      const name = part.slice(0, eqIdx).trim()
      const value = part.slice(eqIdx + 1).trim()
      if (name) initial.set(name, value)
    }
  }

  // null means deleted; undefined means not yet overridden
  const overlay = new Map<string, string | null>()
  const mutations: CookieMutation[] = []

  const jar: CookieJar = {
    get(name) {
      if (overlay.has(name)) {
        const v = overlay.get(name)
        return v === null ? undefined : v
      }
      return initial.get(name)
    },
    set(name, value, options) {
      overlay.set(name, value)
      mutations.push({ name, value, options })
    },
    delete(name) {
      overlay.set(name, null)
      mutations.push({ name, delete: true })
    },
  }

  return { jar, mutations }
}
