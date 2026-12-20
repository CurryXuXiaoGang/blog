import type { AuthApi, AuthTokens, CallContext, Result } from '@/lib/auth-api'
import {
  type CookieJar,
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  jwtExp,
  writeSession,
  clearSession,
} from './cookies'

export type Coalescer = (
  refreshToken: string,
  run: () => Promise<Result<AuthTokens>>,
) => Promise<Result<AuthTokens>>

// Concurrent calls for the same refresh token share a single run() invocation
export function createRenewalCoalescer(): Coalescer {
  const inFlight = new Map<string, Promise<Result<AuthTokens>>>()
  return (refreshToken, run) => {
    const existing = inFlight.get(refreshToken)
    if (existing) return existing
    const promise = run().finally(() => {
      inFlight.delete(refreshToken)
    })
    inFlight.set(refreshToken, promise)
    return promise
  }
}

export const defaultCoalescer: Coalescer = createRenewalCoalescer()

export type RenewOutcome =
  | { kind: 'none' }
  | { kind: 'fresh' }
  | { kind: 'renewed'; tokens: AuthTokens }
  | { kind: 'rejected' }
  | { kind: 'unavailable' }

// Renewal is triggered when access is missing or exp ≤ now+30s AND a refresh token is present.
// 401 from refresh → rejected (session cleared); network/unavailable → unavailable (cookies untouched);
// no cookies at all → none; access is fresh → fresh.
export async function renewIfNeeded(deps: {
  api: AuthApi
  jar: CookieJar
  ctx: CallContext
  nowMs: number
  secure: boolean
  coalesce: Coalescer
}): Promise<RenewOutcome> {
  const { api, jar, ctx, nowMs, secure, coalesce } = deps

  const refreshToken = jar.get(REFRESH_COOKIE)
  const accessToken = jar.get(ACCESS_COOKIE)

  // Nothing to work with
  if (!refreshToken && !accessToken) return { kind: 'none' }

  // Access token is fresh — no renewal needed
  if (accessToken) {
    const exp = jwtExp(accessToken)
    if (exp !== null && exp > nowMs / 1000 + 30) {
      return { kind: 'fresh' }
    }
  }

  // Access is missing or expiring; can't renew without a refresh token
  if (!refreshToken) return { kind: 'none' }

  const result = await coalesce(refreshToken, () => api.refresh({ refreshToken }, ctx))

  if (result.ok) {
    writeSession(jar, result.value, { nowMs, secure })
    return { kind: 'renewed', tokens: result.value }
  }

  if (result.error.kind === 'unauthorized') {
    clearSession(jar)
    return { kind: 'rejected' }
  }

  // Network failure, timeout, or 5xx — do not touch cookies
  return { kind: 'unavailable' }
}
