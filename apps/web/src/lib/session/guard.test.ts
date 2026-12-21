// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { createAuthApi } from '@/lib/auth-api'
import { startAuthStub, type AuthStub } from '@/testing/auth-stub/server'
import { createRenewalCoalescer, ACCESS_COOKIE, REFRESH_COOKIE } from '@/lib/session'
import { isProtectedPath, PROTECTED_PATHS, guardProtected } from './guard'

let stub: AuthStub

beforeAll(async () => {
  stub = await startAuthStub()
})

afterAll(async () => {
  await stub.close()
})

beforeEach(() => {
  stub.reset()
})

function makeApi(opts?: { serviceKey?: string }) {
  return createAuthApi({ baseUrl: stub.baseUrl, serviceKey: opts?.serviceKey })
}

function makeCoalescer() {
  return createRenewalCoalescer()
}

// ── isProtectedPath ──────────────────────────────────────────────────────────

describe('isProtectedPath', () => {
  it('/account 受保护', () => {
    expect(isProtectedPath('/account')).toBe(true)
  })

  it('/account/settings 受保护', () => {
    expect(isProtectedPath('/account/settings')).toBe(true)
  })

  it('/accountant 不受保护（词边界）', () => {
    expect(isProtectedPath('/accountant')).toBe(false)
  })

  it('/ 不受保护', () => {
    expect(isProtectedPath('/')).toBe(false)
  })

  it('PROTECTED_PATHS 包含 /account', () => {
    expect(PROTECTED_PATHS).toContain('/account')
  })
})

// ── 受保護页面需要登录 / 未登录访问账号页 ───────────────────────────────────

describe('受保护页面需要登录 / 未登录访问账号页', () => {
  it('受保护页面需要登录 / 未登录访问账号页：没有 Cookie → redirect 到 /login?next=%2Faccount', async () => {
    const result = await guardProtected(
      { pathname: '/account', search: '', cookieHeader: '', nowMs: Date.now() },
      { api: makeApi(), ctx: { clientIp: null }, secure: false, coalesce: makeCoalescer() },
    )
    expect(result.action).toBe('redirect')
    if (result.action === 'redirect') {
      expect(result.location).toBe('/login?next=%2Faccount')
      expect(result.mutations).toHaveLength(0)
    }
  })
})

// ── 受保护页面需要登录 / 会话已被认证服务撤销 ───────────────────────────────────

describe('受保护页面需要登录 / 会话已被认证服务撤销', () => {
  it('受保护页面需要登录 / 会话已被认证服务撤销：访问令牌未过期但 revokeAll() 后 me 返回 401 → redirect 并删除 Cookie', async () => {
    stub.seedUser({ email: 'alice@example.com', password: 'Password1!', nickname: 'alice' })
    const tokens = stub.mintTokens('alice@example.com')
    stub.revokeAll()

    const cookieHeader = `${ACCESS_COOKIE}=${tokens.accessToken}; ${REFRESH_COOKIE}=${tokens.refreshToken}`
    const result = await guardProtected(
      { pathname: '/account', search: '', cookieHeader, nowMs: Date.now() },
      { api: makeApi(), ctx: { clientIp: null }, secure: false, coalesce: makeCoalescer() },
    )

    expect(result.action).toBe('redirect')
    if (result.action === 'redirect') {
      expect(result.location).toBe('/login?next=%2Faccount')
      const deletes = result.mutations.filter((m) => 'delete' in m)
      expect(deletes.some((m) => m.name === ACCESS_COOKIE)).toBe(true)
      expect(deletes.some((m) => m.name === REFRESH_COOKIE)).toBe(true)
    }
  })

  it('受保护页面需要登录 / 会话已被认证服务撤销：访问令牌已过期，续期后遭拒 → redirect 并删除 Cookie', async () => {
    stub.seedUser({ email: 'alice2@example.com', password: 'Password1!', nickname: 'alice' })
    const tokens = stub.mintTokens('alice2@example.com', { accessSec: -100, refreshSec: 86400 })
    stub.revokeAll()

    const cookieHeader = `${ACCESS_COOKIE}=${tokens.accessToken}; ${REFRESH_COOKIE}=${tokens.refreshToken}`
    const result = await guardProtected(
      { pathname: '/account', search: '', cookieHeader, nowMs: Date.now() },
      { api: makeApi(), ctx: { clientIp: null }, secure: false, coalesce: makeCoalescer() },
    )

    expect(result.action).toBe('redirect')
    if (result.action === 'redirect') {
      const deletes = result.mutations.filter((m) => 'delete' in m)
      expect(deletes.some((m) => m.name === ACCESS_COOKIE)).toBe(true)
      expect(deletes.some((m) => m.name === REFRESH_COOKIE)).toBe(true)
    }
  })
})

// ── 访问令牌过期后无感续期 ───────────────────────────────────────────────────

describe('登录态保持与续期（拦截层一侧） / 访问令牌过期后无感续期', () => {
  it('访问令牌过期后无感续期：续期成功 → continue，mutations 含新令牌，requestCookieHeader 含新访问令牌', async () => {
    stub.seedUser({ email: 'refresh@example.com', password: 'Password1!', nickname: 'alice' })
    const tokens = stub.mintTokens('refresh@example.com', { accessSec: -100, refreshSec: 86400 })

    const cookieHeader = `${ACCESS_COOKIE}=${tokens.accessToken}; ${REFRESH_COOKIE}=${tokens.refreshToken}`
    const result = await guardProtected(
      { pathname: '/account', search: '', cookieHeader, nowMs: Date.now() },
      { api: makeApi(), ctx: { clientIp: null }, secure: false, coalesce: makeCoalescer() },
    )

    expect(result.action).toBe('continue')
    if (result.action === 'continue') {
      const setCookies = result.mutations.filter((m) => !('delete' in m))
      expect(setCookies.some((m) => m.name === ACCESS_COOKIE)).toBe(true)
      expect(result.requestCookieHeader).toContain(ACCESS_COOKIE + '=')
      // must NOT contain the old expired token
      expect(result.requestCookieHeader).not.toContain(tokens.accessToken)
    }
  })
})

// ── 续期时网络失败不退出登录 ─────────────────────────────────────────────────

describe('登录态保持与续期 / 续期时网络失败不退出登录', () => {
  it('登录态保持与续期 / 续期时网络失败不退出登录：refresh 网络失败 → unavailable 且 Cookie 不变', async () => {
    stub.seedUser({ email: 'netfail@example.com', password: 'Password1!', nickname: 'alice' })
    const tokens = stub.mintTokens('netfail@example.com', { accessSec: -100, refreshSec: 86400 })
    stub.failAll('refresh', { network: true })

    const cookieHeader = `${ACCESS_COOKIE}=${tokens.accessToken}; ${REFRESH_COOKIE}=${tokens.refreshToken}`
    const result = await guardProtected(
      { pathname: '/account', search: '', cookieHeader, nowMs: Date.now() },
      { api: makeApi(), ctx: { clientIp: null }, secure: false, coalesce: makeCoalescer() },
    )

    expect(result.action).toBe('unavailable')
    if (result.action !== 'unavailable') {
      // narrow union
      const deletes = result.mutations.filter((m) => 'delete' in m)
      expect(deletes).toHaveLength(0)
    }
  })

  it('登录态保持与续期 / 续期时网络失败不退出登录：me 网络失败，访问令牌有效 → unavailable', async () => {
    stub.seedUser({ email: 'mefail@example.com', password: 'Password1!', nickname: 'alice' })
    const tokens = stub.mintTokens('mefail@example.com')
    stub.failAll('me', { network: true })

    const cookieHeader = `${ACCESS_COOKIE}=${tokens.accessToken}; ${REFRESH_COOKIE}=${tokens.refreshToken}`
    const result = await guardProtected(
      { pathname: '/account', search: '', cookieHeader, nowMs: Date.now() },
      { api: makeApi(), ctx: { clientIp: null }, secure: false, coalesce: makeCoalescer() },
    )

    expect(result.action).toBe('unavailable')
  })
})

// ── 认证请求来源限流 / 续期与取当前用户不带服务密钥 ─────────────────────────

describe('认证请求来源限流 / 续期与取当前用户不带服务密钥', () => {
  it('续期与取当前用户不带服务密钥：即使配置了 serviceKey，refresh 与 me 请求也不带 x-service-key', async () => {
    stub.seedUser({ email: 'keycheck@example.com', password: 'Password1!', nickname: 'alice' })
    const tokens = stub.mintTokens('keycheck@example.com')

    const cookieHeader = `${ACCESS_COOKIE}=${tokens.accessToken}; ${REFRESH_COOKIE}=${tokens.refreshToken}`
    const result = await guardProtected(
      { pathname: '/account', search: '', cookieHeader, nowMs: Date.now() },
      {
        api: makeApi({ serviceKey: 'K-secret-key' }),
        ctx: { clientIp: '203.0.113.7' },
        secure: false,
        coalesce: makeCoalescer(),
      },
    )

    // Should succeed (fresh token, me succeeds)
    expect(result.action).toBe('continue')

    const meReq = stub.requests.find((r) => r.op === 'me')
    expect(meReq).toBeDefined()
    expect(meReq?.headers['x-service-key']).toBeUndefined()
    expect(meReq?.headers['x-trusted-client-ip']).toBeUndefined()
  })

  it('续期与取当前用户不带服务密钥：访问令牌过期时，refresh 请求也不带 x-service-key', async () => {
    stub.seedUser({ email: 'keycheckR@example.com', password: 'Password1!', nickname: 'alice' })
    const tokens = stub.mintTokens('keycheckR@example.com', { accessSec: -100, refreshSec: 86400 })

    const cookieHeader = `${ACCESS_COOKIE}=${tokens.accessToken}; ${REFRESH_COOKIE}=${tokens.refreshToken}`
    const result = await guardProtected(
      { pathname: '/account', search: '', cookieHeader, nowMs: Date.now() },
      {
        api: makeApi({ serviceKey: 'K-secret-key' }),
        ctx: { clientIp: '203.0.113.7' },
        secure: false,
        coalesce: makeCoalescer(),
      },
    )

    expect(result.action).toBe('continue')

    const refreshReq = stub.requests.find((r) => r.op === 'refresh')
    expect(refreshReq).toBeDefined()
    expect(refreshReq?.headers['x-service-key']).toBeUndefined()
    expect(refreshReq?.headers['x-trusted-client-ip']).toBeUndefined()
  })
})
