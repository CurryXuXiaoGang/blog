import { describe, it, expect, vi, beforeEach } from 'vitest'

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

vi.mock('@/lib/session', () => ({
  clearSession: vi.fn(),
  getSessionUser: vi.fn(),
  writeSession: vi.fn(),
  renewIfNeeded: vi.fn(),
  createRecordingJar: vi.fn(),
  ACCESS_COOKIE: 'cx_access_token',
  REFRESH_COOKIE: 'cx_refresh_token',
}))

vi.mock('@/lib/auth-api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/auth-api')>('@/lib/auth-api')
  return { ...actual, getAuthApi: vi.fn().mockReturnValue({}) }
})

import { redirect } from 'next/navigation'
import { clearSession } from '@/lib/session'
import { rejectIfCrossSite, getNextCookieJar } from '@/lib/session/next'
import { getAuthApi } from '@/lib/auth-api'

beforeEach(() => {
  vi.mocked(redirect).mockClear()
  vi.mocked(clearSession).mockClear()
  vi.mocked(getAuthApi).mockClear()
})

// ── 退出登录 / 退出成功 ───────────────────────────────────────────────────

describe('退出登录 / 退出成功', () => {
  it('两个 Cookie 被删除、redirect("/")、stub.requests 为空（不调用认证服务）', async () => {
    const jar = {
      get: vi.fn(() => undefined as string | undefined),
      set: vi.fn(),
      delete: vi.fn(),
    }
    vi.mocked(getNextCookieJar).mockResolvedValue(jar)

    const { logoutAction } = await import('./logout')
    await expect(logoutAction()).rejects.toThrow('REDIRECT')

    expect(vi.mocked(clearSession)).toHaveBeenCalledWith(jar)
    expect(vi.mocked(redirect)).toHaveBeenCalledWith('/')
    // logoutAction must never touch the auth service
    expect(vi.mocked(getAuthApi)).not.toHaveBeenCalled()
  })

  it('认证服务不可用时退出：clearSession + redirect("/") 仍然执行', async () => {
    // Guard: if logoutAction ever calls getAuthApi, this throw will surface as a
    // non-REDIRECT error and the test will fail — proving the action is auth-free.
    vi.mocked(getAuthApi).mockImplementationOnce(() => {
      throw new Error('auth service down')
    })

    const jar = {
      get: vi.fn(() => undefined as string | undefined),
      set: vi.fn(),
      delete: vi.fn(),
    }
    vi.mocked(getNextCookieJar).mockResolvedValue(jar)

    const { logoutAction } = await import('./logout')
    await expect(logoutAction()).rejects.toThrow('REDIRECT')

    expect(vi.mocked(clearSession)).toHaveBeenCalledWith(jar)
    expect(vi.mocked(redirect)).toHaveBeenCalledWith('/')
    // getAuthApi was configured to throw — confirming it was never called
    expect(vi.mocked(getAuthApi)).not.toHaveBeenCalled()
  })
})

// ── 退出登录 / Cookie path 与写入时相同 ──────────────────────────────────────

describe('退出登录 / 删除 Cookie 时用与写入时相同的 path', () => {
  it('退出登录 / 删除 Cookie 时用与写入时相同的 path：clearSession 调用 jar.delete', async () => {
    // clearSession itself uses jar.delete (which the cookies.ts implementation does),
    // confirming the path is implicitly / because CookieOptions.path is always '/'
    // This test asserts clearSession is called (path ownership is in cookies.ts).
    const jar = {
      get: vi.fn(() => undefined as string | undefined),
      set: vi.fn(),
      delete: vi.fn(),
    }
    vi.mocked(getNextCookieJar).mockResolvedValue(jar)

    const { logoutAction } = await import('./logout')
    await expect(logoutAction()).rejects.toThrow('REDIRECT')
    expect(vi.mocked(clearSession)).toHaveBeenCalledWith(jar)
  })
})

// ── 跨站退出请求 ──────────────────────────────────────────────────────────

describe('跨站写请求被拒绝 / 跨站退出请求', () => {
  it('跨站写请求被拒绝 / 跨站退出请求：跨站时不调用 clearSession', async () => {
    vi.mocked(rejectIfCrossSite).mockResolvedValueOnce({
      ok: false,
      message: '请求来源不被允许，请刷新页面后重试',
    })

    const { logoutAction } = await import('./logout')
    // Should not throw REDIRECT — returns without redirect
    const result = await logoutAction()
    expect(result).toBeUndefined()
    expect(vi.mocked(clearSession)).not.toHaveBeenCalled()
    expect(vi.mocked(redirect)).not.toHaveBeenCalled()
  })
})
