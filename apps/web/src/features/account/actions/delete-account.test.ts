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
import { getServerConfig } from '@/lib/config/env'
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

    await expect(deleteAccountAction()).rejects.toThrow('REDIRECT')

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

    await expect(deleteAccountAction()).rejects.toThrow('REDIRECT')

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

    await expect(deleteAccountAction()).rejects.toThrow('REDIRECT')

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

    const result = await deleteAccountAction()

    expect(result).toEqual({ ok: false, message: crossSiteMsg })
    expect(vi.mocked(getAuthApi)).not.toHaveBeenCalled()
    expect(vi.mocked(clearSession)).not.toHaveBeenCalled()
    expect(vi.mocked(redirect)).not.toHaveBeenCalled()
  })
})

// ── 注销过程的日志不含令牌 ───────────────────────────────────────────────

describe('确认后注销账号并结束登录态 / 注销过程的日志不含令牌', () => {
  it('注销过程的日志不含令牌', async () => {
    // Same shape as the e2e service key (already allow-listed in .gitleaks.toml). Long enough that a
    // substring match is meaningful; a one-letter key would match almost anything.
    const SERVICE_KEY = 'e2e-test-service-key-for-playwright-only-aaaa'

    const logLines: string[] = []
    // No `secrets` on purpose: if the action ever logged the key or a token, the redaction layer
    // must not be able to hide it from this test.
    vi.mocked(getServerLogger).mockReturnValueOnce(
      createLogger({ sink: (line) => logLines.push(line) }),
    )
    // The key is configured in the process, exactly as in production.
    vi.mocked(getServerConfig).mockReturnValueOnce({
      authApiBaseUrl: 'http://localhost:3100/api',
      authApiServiceKey: SERVICE_KEY,
      siteOrigin: 'http://localhost:3100',
      trustedProxyHops: 1,
      secureCookies: false,
    })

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

    await expect(deleteAccountAction()).rejects.toThrow('REDIRECT')

    expect(logLines.length).toBeGreaterThan(0)
    for (const line of logLines) {
      expect(line).not.toContain('access-token-secret')
      expect(line).not.toContain('refresh-token-secret')
      expect(line).not.toContain(SERVICE_KEY)
      // also no leading fragment of the key
      expect(line).not.toContain(SERVICE_KEY.slice(0, 16))
    }
    expect(logLines.some((line) => line.includes('account_delete_succeeded'))).toBe(true)
  })
})

// ── 注销失败时可重试 ───────────────────────────────────────────────────────

describe('注销失败时可重试 / 认证服务返回服务端错误', () => {
  it('认证服务返回服务端错误', async () => {
    const logLines: string[] = []
    vi.mocked(getServerLogger).mockReturnValueOnce(
      createLogger({
        sink: (line) => logLines.push(line),
        secrets: [],
      }),
    )

    vi.spyOn(session, 'renewIfNeeded').mockResolvedValueOnce({ kind: 'fresh' })

    const jar = {
      get: vi.fn((n: string) => (n === ACCESS_COOKIE ? 'access-1' : undefined)),
      set: vi.fn(),
      delete: vi.fn(),
    }
    vi.mocked(getNextCookieJar).mockResolvedValueOnce(jar)

    const errorMessage = '服务暂时不可用，请稍后重试'
    const deleteAccountFn = vi.fn().mockResolvedValue({
      ok: false,
      error: { kind: 'unavailable', status: 500, message: errorMessage },
    })
    vi.mocked(getAuthApi).mockReturnValue({ deleteAccount: deleteAccountFn } as unknown as AuthApi)

    const { deleteAccountAction } = await import('./delete-account')

    const result = await deleteAccountAction()

    expect(result).toEqual({ ok: false, message: '注销失败，请稍后重试' })
    expect(vi.mocked(clearSession)).not.toHaveBeenCalled()
    expect(vi.mocked(redirect)).not.toHaveBeenCalled()
    // Log must contain account_delete_failed with status and kind, but not the error message text
    const failureLine = logLines.find((l) => l.includes('account_delete_failed'))
    expect(failureLine).toBeDefined()
    const parsed = JSON.parse(failureLine!)
    expect(parsed.status).toBe(500)
    expect(parsed.kind).toBe('unavailable')
    expect(parsed.message).toBeUndefined()
    expect(failureLine).not.toContain(errorMessage)
    // Token must not appear in the log — guards against future regressions that add accessToken to the log object
    expect(failureLine).not.toContain('access-1')
    // Exact key set: only the two diagnostic fields plus the logger envelope (event/level/time)
    expect(Object.keys(parsed).sort()).toEqual(['event', 'kind', 'level', 'status', 'time'])
  })
})

describe('注销失败时可重试 / 响应格式不符按失败处理', () => {
  it('响应格式不符按失败处理', async () => {
    const logLines: string[] = []
    vi.mocked(getServerLogger).mockReturnValueOnce(
      createLogger({
        sink: (line) => logLines.push(line),
        secrets: [],
      }),
    )

    vi.spyOn(session, 'renewIfNeeded').mockResolvedValueOnce({ kind: 'fresh' })

    const jar = {
      get: vi.fn((n: string) => (n === ACCESS_COOKIE ? 'access-1' : undefined)),
      set: vi.fn(),
      delete: vi.fn(),
    }
    vi.mocked(getNextCookieJar).mockResolvedValueOnce(jar)

    const deleteAccountFn = vi.fn().mockResolvedValue({
      ok: false,
      error: { kind: 'unavailable', status: 200, message: 'unexpected response body' },
    })
    vi.mocked(getAuthApi).mockReturnValue({ deleteAccount: deleteAccountFn } as unknown as AuthApi)

    const { deleteAccountAction } = await import('./delete-account')

    const result = await deleteAccountAction()

    expect(result).toEqual({ ok: false, message: '注销失败，请稍后重试' })
    expect(vi.mocked(clearSession)).not.toHaveBeenCalled()
    expect(vi.mocked(redirect)).not.toHaveBeenCalled()
    const failureLine = logLines.find((l) => l.includes('account_delete_failed'))
    expect(failureLine).toBeDefined()
    const parsed = JSON.parse(failureLine!)
    expect(parsed.status).toBe(200)
    expect(parsed.kind).toBe('unavailable')
    expect(parsed.message).toBeUndefined()
    // Token must not appear in the log — guards against future regressions that add accessToken to the log object
    expect(failureLine).not.toContain('access-1')
    // Exact key set: only the two diagnostic fields plus the logger envelope (event/level/time)
    expect(Object.keys(parsed).sort()).toEqual(['event', 'kind', 'level', 'status', 'time'])
  })
})

describe('注销失败时可重试 / 续期时网络失败不注销也不退出登录', () => {
  it('续期时网络失败不注销也不退出登录', async () => {
    // No `secrets` on purpose: a leak must not be masked by the redaction layer.
    const logLines: string[] = []
    vi.mocked(getServerLogger).mockReturnValueOnce(
      createLogger({ sink: (line) => logLines.push(line) }),
    )

    vi.spyOn(session, 'renewIfNeeded').mockResolvedValueOnce({ kind: 'unavailable' })

    const deleteAccountFn = vi.fn()
    vi.mocked(getAuthApi).mockReturnValue({ deleteAccount: deleteAccountFn } as unknown as AuthApi)

    const jar = {
      get: vi.fn((n: string) => {
        if (n === ACCESS_COOKIE) return 'renew-fail-access-token-0123456789abcdef'
        if (n === REFRESH_COOKIE) return 'renew-fail-refresh-token-0123456789abcdef'
        return undefined
      }),
      set: vi.fn(),
      delete: vi.fn(),
    }
    vi.mocked(getNextCookieJar).mockResolvedValueOnce(jar)

    const { deleteAccountAction } = await import('./delete-account')

    const result = await deleteAccountAction()

    expect(result).toEqual({ ok: false, message: '注销失败，请稍后重试' })
    expect(deleteAccountFn).not.toHaveBeenCalled()
    expect(vi.mocked(clearSession)).not.toHaveBeenCalled()
    expect(vi.mocked(redirect)).not.toHaveBeenCalled()

    // 注销失败需要可排查（design.md D12）：续期失败也要有一条 account_delete_failed，
    // 字段只有 status 与 kind；续期结果不带状态码，所以 status 为 null。
    expect(logLines).toHaveLength(1)
    const failureLine = logLines[0]!
    const parsed = JSON.parse(failureLine)
    expect(parsed.event).toBe('account_delete_failed')
    expect(parsed.status).toBeNull()
    expect(parsed.kind).toBe('unavailable')
    expect(Object.keys(parsed).sort()).toEqual(['event', 'kind', 'level', 'status', 'time'])
    expect(failureLine).not.toContain('renew-fail-access-token')
    expect(failureLine).not.toContain('renew-fail-refresh-token')
  })
})

// ── 注销时登录已失效 ───────────────────────────────────────────────────────

describe('注销时登录已失效 / 点击时已没有会话', () => {
  it('点击时已没有会话', async () => {
    vi.spyOn(session, 'renewIfNeeded').mockResolvedValueOnce({ kind: 'none' })

    const deleteAccountFn = vi.fn()
    vi.mocked(getAuthApi).mockReturnValue({ deleteAccount: deleteAccountFn } as unknown as AuthApi)

    const jar = {
      get: vi.fn(() => undefined as string | undefined),
      set: vi.fn(),
      delete: vi.fn(),
    }
    vi.mocked(getNextCookieJar).mockResolvedValueOnce(jar)

    const { deleteAccountAction } = await import('./delete-account')

    await expect(deleteAccountAction()).rejects.toThrow('REDIRECT')

    expect(deleteAccountFn).not.toHaveBeenCalled()
    expect(vi.mocked(clearSession)).toHaveBeenCalledWith(jar)
    expect(vi.mocked(redirect)).toHaveBeenCalledWith('/login?next=%2Faccount')
  })

  it('续期被拒绝时也跳转', async () => {
    vi.spyOn(session, 'renewIfNeeded').mockResolvedValueOnce({ kind: 'rejected' })

    const deleteAccountFn = vi.fn()
    vi.mocked(getAuthApi).mockReturnValue({ deleteAccount: deleteAccountFn } as unknown as AuthApi)

    const jar = {
      get: vi.fn(() => undefined as string | undefined),
      set: vi.fn(),
      delete: vi.fn(),
    }
    vi.mocked(getNextCookieJar).mockResolvedValueOnce(jar)

    const { deleteAccountAction } = await import('./delete-account')

    await expect(deleteAccountAction()).rejects.toThrow('REDIRECT')

    expect(deleteAccountFn).not.toHaveBeenCalled()
    expect(vi.mocked(clearSession)).toHaveBeenCalledWith(jar)
    expect(vi.mocked(redirect)).toHaveBeenCalledWith('/login?next=%2Faccount')
  })
})

describe('注销时登录已失效 / 认证服务拒绝访问令牌', () => {
  it('认证服务拒绝访问令牌', async () => {
    vi.spyOn(session, 'renewIfNeeded').mockResolvedValueOnce({ kind: 'fresh' })

    const jar = {
      get: vi.fn((n: string) => (n === ACCESS_COOKIE ? 'access-1' : undefined)),
      set: vi.fn(),
      delete: vi.fn(),
    }
    vi.mocked(getNextCookieJar).mockResolvedValueOnce(jar)

    const deleteAccountFn = vi.fn().mockResolvedValue({
      ok: false,
      error: { kind: 'unauthorized', status: 401, message: '令牌已失效' },
    })
    vi.mocked(getAuthApi).mockReturnValue({ deleteAccount: deleteAccountFn } as unknown as AuthApi)

    const { deleteAccountAction } = await import('./delete-account')

    await expect(deleteAccountAction()).rejects.toThrow('REDIRECT')

    expect(vi.mocked(clearSession)).toHaveBeenCalledWith(jar)
    expect(vi.mocked(redirect)).toHaveBeenCalledWith('/login?next=%2Faccount')
  })
})
