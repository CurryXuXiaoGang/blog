/**
 * Thin wrappers around next/headers to make server-action code testable
 * without loading the full Next.js runtime.
 *
 * Tests mock this module directly instead of mocking next/headers.
 */
import { cookies, headers } from 'next/headers'
import type { CallContext } from '@/lib/auth-api'
import type { CookieJar, CookieOptions } from '@/lib/session/cookies'
import { resolveClientIp } from '@/lib/security/client-ip'
import { assertSameOrigin } from '@/lib/security/origin'
import { getServerConfig } from '@/lib/config/env'

export async function getCallContext(): Promise<CallContext> {
  const h = await headers()
  const xff = h.get('x-forwarded-for')
  const { trustedProxyHops } = getServerConfig()
  const clientIp = resolveClientIp(xff, trustedProxyHops)
  return { clientIp }
}

export async function rejectIfCrossSite(): Promise<{ ok: true } | { ok: false; message: string }> {
  const h = await headers()
  const { siteOrigin } = getServerConfig()
  const result = assertSameOrigin(h, siteOrigin)
  if (!result.ok) {
    return { ok: false, message: '请求来源不被允许，请刷新页面后重试' }
  }
  return { ok: true }
}

export async function getNextCookieJar(): Promise<CookieJar> {
  const store = await cookies()
  return {
    get(name: string): string | undefined {
      return store.get(name)?.value
    },
    set(name: string, value: string, options: CookieOptions): void {
      store.set(name, value, options)
    },
    delete(name: string): void {
      store.delete(name)
    },
  }
}
