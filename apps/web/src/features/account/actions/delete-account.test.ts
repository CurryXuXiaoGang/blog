import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// ── Mocks ─────────────────────────────────────────────────────────────────

vi.mock('next/navigation', () => ({
  redirect: vi.fn(() => {
    throw new Error('REDIRECT')
  }),
}))

vi.mock('@/lib/session/next', () => ({
  rejectIfCrossSite: vi.fn().mockResolvedValue({ ok: true }),
  getNextCookieJar: vi.fn().mockResolvedValue({
    get: vi.fn(() => undefined),
    set: vi.fn(),
    delete: vi.fn(),
  }),
  getCallContext: vi.fn().mockResolvedValue({ clientIp: null }),
}))

// Partial mock: keep real renewIfNeeded and defaultCoalescer; clearSession is observable
vi.mock('@/lib/session', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/session')>()),
  clearSession: vi.fn(),
}))

vi.mock('@/lib/auth-api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/auth-api')>('@/lib/auth-api')
  return { ...actual, getAuthApi: vi.fn().mockReturnValue({}) }
})

vi.mock('@/lib/logging/server-logger', () => ({
  getServerLogger: vi.fn().mockReturnValue({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}))

vi.mock('@/lib/config/env', async () => {
  const actual = await vi.importActual<typeof import('@/lib/config/env')>('@/lib/config/env')
  return {
    ...actual,
    getServerConfig: vi.fn().mockReturnValue({
      authApiBaseUrl: 'http://localhost:3100/api',
      authApiServiceKey: null,
      siteOrigin: 'http://localhost:3100',
      trustedProxyHops: 1,
      secureCookies: false,
    }),
    getServiceKey: vi.fn().mockReturnValue(null),
  }
})

import { redirect } from 'next/navigation'
import { clearSession, ACCESS_COOKIE, REFRESH_COOKIE } from '@/lib/session'
import * as session from '@/lib/session'
import { rejectIfCrossSite, getNextCookieJar, getCallContext } from '@/lib/session/next'
import { getAuthApi } from '@/lib/auth-api'
import { getServerLogger } from '@/lib/logging/server-logger'
import { createLogger } from '@/lib/logging/logger'
import type { AuthApi } from '@/lib/auth-api'

// ── Helpers ────────────────────────────────────────────────────────────────

// Build a minimal fake JWT whose payload contains only { exp }
function makeExpJwt(exp: number): string {
  const payload = Buffer.from(JSON.stringify({ exp })).toString('base64url')
  return `eyJhbGciOiJub25lIn0.${payload}.sig`
}

// ── Lifecycle ──────────────────────────────────────────────────────────────

afterEach(() => {
  vi.restoreAllMocks() // restore vi.spyOn spies (e.g. renewIfNeeded)
})

beforeEach(() => {
  vi.mocked(redirect).mockClear()
  vi.mocked(clearSession).mockClear()
  vi.mocked(rejectIfCrossSite).mockClear()
  vi.mocked(getNextCookieJar).mockClear()
  vi.mocked(getCallContext).mockClear()
  vi.mocked(getAuthApi).mockClear()
  vi.mocked(getServerLogger).mockClear()
})

// ── 注销成功 ─────────────────────────────────────────────────────────────

describe('确认后注销账号并结束登录态 / 注销成功', () => {
  it('注销成功', async () => {
    const ctx = { clientIp: '1.2.3.4' }
    vi.mocked(getCallContext).mockResolvedValueOnce(ctx)

    vi.spyOn(session, 'renewIfNeeded').mockResolvedValueOnce({ kind: 'fresh' })

    const jar = {
      get: vi.fn((n: string) => (n === ACCESS_COOKIE ? 'access-1' : undefined)),
      set: vi.fn(),
      delete: vi.fn(),
    }
    vi.mocked(getNextCookieJar).mockResolvedValueOnce(jar)

    const deleteAccountFn = vi.fn().mockResolvedValue({ ok: true, value: { success: true } })
    vi.mocked(getAuthApi).mockReturnValue({ deleteAccount: deleteAccountFn } as unknown as AuthApi)

    const { deleteAccountAction } = await import('./delete-account')
    const fd = new FormData()

    await expect(deleteAccountAction(null, fd)).rejects.toThrow('REDIRECT')

    expect(deleteAccountFn).toHaveBeenCalledWith('access-1', ctx)
    expect(vi.mocked(clearSession)).toHaveBeenCalledWith(jar)
    expect(vi.mocked(redirect)).toHaveBeenCalledWith('/?notice=account-deleted')
  })
})

// ── 访问令牌过期时先续期再注销 ─────────────────────────────────────────────

describe('确认后注销账号并结束登录态 / 访问令牌过期时先续期再注销', () => {
  it('访问令牌过期时先续期再注销', async () => {
    const callOrder: string[] = []

    vi.spyOn(session, 'renewIfNeeded').mockImplementation(async () => {
      callOrder.push('renewIfNeeded')
      return { kind: 'renewed', tokens: { accessToken: 'new-access', refreshToken: 'new-refresh' } }
    })

    const deleteAccountFn = vi.fn().mockImplementation(async () => {
      callOrder.push('deleteAccount')
      return { ok: true, value: { success: true } }
    })
    vi.mocked(getAuthApi).mockReturnValue({ deleteAccount: deleteAccountFn } as unknown as AuthApi)

    const jar = {
      get: vi.fn(() => undefined as string | undefined),
      set: vi.fn(),
      delete: vi.fn(),
    }
    vi.mocked(getNextCookieJar).mockResolvedValueOnce(jar)

    const { deleteAccountAction } = await import('./delete-account')
    const fd = new FormData()

    await expect(deleteAccountAction(null, fd)).rejects.toThrow('REDIRECT')

    expect(deleteAccountFn).toHaveBeenCalledWith('new-access', expect.anything())
    expect(callOrder.indexOf('renewIfNeeded')).toBeLessThan(callOrder.indexOf('deleteAccount'))
  })
})

// ── 访问令牌 10 秒后到期也先续期 ───────────────────────────────────────────

describe('确认后注销账号并结束登录态 / 访问令牌 10 秒后到期也先续期', () => {
  it('访问令牌 10 秒后到期也先续期', async () => {
    const nowSec = Math.floor(Date.now() / 1000)
    // exp = now + 10s, which is within the 30s renewal threshold
    const expiredSoonJwt = makeExpJwt(nowSec + 10)

    const refreshFn = vi.fn().mockResolvedValue({
      ok: true,
      value: { accessToken: 'new-access', refreshToken: 'new-refresh' },
    })
    const deleteAccountFn = vi.fn().mockResolvedValue({ ok: true, value: { success: true } })
    vi.mocked(getAuthApi).mockReturnValue({
      refresh: refreshFn,
      deleteAccount: deleteAccountFn,
    } as unknown as AuthApi)

    const jar = {
      get: vi.fn((n: string) => {
        if (n === ACCESS_COOKIE) return expiredSoonJwt
        if (n === REFRESH_COOKIE) return 'refresh-1'
        return undefined
      }),
      set: vi.fn(),
      delete: vi.fn(),
    }
    vi.mocked(getNextCookieJar).mockResolvedValueOnce(jar)

    const { deleteAccountAction } = await import('./delete-account')
    const fd = new FormData()

    await expect(deleteAccountAction(null, fd)).rejects.toThrow('REDIRECT')

    expect(refreshFn).toHaveBeenCalled()
    expect(deleteAccountFn).toHaveBeenCalledWith('new-access', expect.anything())
  })
})

// ── 跨站注销账号请求 ─────────────────────────────────────────────────────

describe('跨站写请求被拒绝 / 跨站注销账号请求', () => {
  it('跨站注销账号请求', async () => {
    const crossSiteMsg = '请求来源不被允许，请刷新页面后重试'
    vi.mocked(rejectIfCrossSite).mockResolvedValueOnce({
      ok: false,
      message: crossSiteMsg,
    })

    const { deleteAccountAction } = await import('./delete-account')
    const fd = new FormData()

    const result = await deleteAccountAction(null, fd)

    expect(result).toEqual({ ok: false, message: crossSiteMsg })
    expect(vi.mocked(getAuthApi)).not.toHaveBeenCalled()
    expect(vi.mocked(clearSession)).not.toHaveBeenCalled()
    expect(vi.mocked(redirect)).not.toHaveBeenCalled()
  })
})

// ── 注销过程的日志不含令牌 ───────────────────────────────────────────────

describe('确认后注销账号并结束登录态 / 注销过程的日志不含令牌', () => {
  it('注销过程的日志不含令牌', async () => {
    const logLines: string[] = []
    vi.mocked(getServerLogger).mockReturnValueOnce(
      createLogger({
        sink: (line) => logLines.push(line),
        secrets: ['K'],
      }),
    )

    vi.spyOn(session, 'renewIfNeeded').mockResolvedValueOnce({ kind: 'fresh' })

    const jar = {
      get: vi.fn((n: string) => {
        if (n === ACCESS_COOKIE) return 'access-token-secret'
        if (n === REFRESH_COOKIE) return 'refresh-token-secret'
        return undefined
      }),
      set: vi.fn(),
      delete: vi.fn(),
    }
    vi.mocked(getNextCookieJar).mockResolvedValueOnce(jar)

    const deleteAccountFn = vi.fn().mockResolvedValue({ ok: true, value: { success: true } })
    vi.mocked(getAuthApi).mockReturnValue({ deleteAccount: deleteAccountFn } as unknown as AuthApi)

    const { deleteAccountAction } = await import('./delete-account')
    const fd = new FormData()

    await expect(deleteAccountAction(null, fd)).rejects.toThrow('REDIRECT')

    expect(logLines.length).toBeGreaterThan(0)
    for (const line of logLines) {
      expect(line).not.toContain('access-token-secret')
      expect(line).not.toContain('refresh-token-secret')
      expect(line).not.toContain('K')
    }
    expect(logLines.some((line) => line.includes('account_delete_succeeded'))).toBe(true)
  })
})
