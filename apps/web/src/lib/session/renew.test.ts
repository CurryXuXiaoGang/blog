// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { createAuthApi } from '@/lib/auth-api'
import { startAuthStub, type AuthStub } from '@/testing/auth-stub/server'
import { createRenewalCoalescer, renewIfNeeded } from './renew'
import { createRecordingJar, ACCESS_COOKIE, REFRESH_COOKIE } from './cookies'
import type { CookieMutation } from './cookies'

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

function isSetMutation(m: CookieMutation): m is {
  name: string
  value: string
  options: { httpOnly: true; sameSite: 'lax'; secure: boolean; path: '/'; maxAge: number }
} {
  return !('delete' in m)
}

describe('登録態保持与续期 / 访问令牌过期后无感续期', () => {
  it('访问令牌已过期、刷新令牌有效 → renewed，Cookie 被改写', async () => {
    const email = 'expire-access@example.com'
    stub.seedUser({ email, password: 'Password1!', nickname: 'alice' })
    // accessSec: -100 produces a token whose exp is 100s in the past
    const tokens = stub.mintTokens(email, { accessSec: -100, refreshSec: 86400 })

    const { jar, mutations } = createRecordingJar(
      `${ACCESS_COOKIE}=${tokens.accessToken}; ${REFRESH_COOKIE}=${tokens.refreshToken}`,
    )

    const result = await renewIfNeeded({
      api: makeApi(),
      jar,
      ctx: { clientIp: null },
      nowMs: Date.now(),
      secure: false,
      coalesce: createRenewalCoalescer(),
    })

    expect(result.kind).toBe('renewed')
    // Cookie should be rewritten with fresh tokens
    const setCookies = mutations.filter(isSetMutation)
    expect(setCookies.some((m) => m.name === ACCESS_COOKIE)).toBe(true)
    expect(setCookies.some((m) => m.name === REFRESH_COOKIE)).toBe(true)
  })
})

describe('登録態保持与续期 / 续期时更换刷新令牌', () => {
  it('连续两次续期，stub.requests 里 refresh 请求的 body 依次是 R1、R2', async () => {
    const email = 'token-rotation@example.com'
    stub.seedUser({ email, password: 'Password1!', nickname: 'alice' })
    // Initial tokens: expired access, valid refresh R1
    const initialTokens = stub.mintTokens(email, { accessSec: -100, refreshSec: 86400 })
    const R1 = initialTokens.refreshToken

    const { jar } = createRecordingJar(
      `${ACCESS_COOKIE}=${initialTokens.accessToken}; ${REFRESH_COOKIE}=${initialTokens.refreshToken}`,
    )

    const api = makeApi()

    // First renewal
    const result1 = await renewIfNeeded({
      api,
      jar,
      ctx: { clientIp: null },
      nowMs: Date.now(),
      secure: false,
      coalesce: createRenewalCoalescer(),
    })
    expect(result1.kind).toBe('renewed')
    if (result1.kind !== 'renewed') throw new Error('Expected renewed')
    const R2 = result1.tokens.refreshToken

    // Second renewal: access from first renewal expires in future, so advance nowMs past it
    // The first renewal gave a new access token with default TTL (7200s); use nowMs 3h ahead
    const result2 = await renewIfNeeded({
      api,
      jar,
      ctx: { clientIp: null },
      nowMs: Date.now() + 8_000_000,
      secure: false,
      coalesce: createRenewalCoalescer(),
    })
    expect(result2.kind).toBe('renewed')

    const refreshRequests = stub.requests.filter((r) => r.op === 'refresh')
    expect(refreshRequests).toHaveLength(2)
    expect((refreshRequests[0]?.body as Record<string, unknown>)['refreshToken']).toBe(R1)
    expect((refreshRequests[1]?.body as Record<string, unknown>)['refreshToken']).toBe(R2)
  })
})

describe('登録態保持与续期 / 刷新令牌被拒绝', () => {
  it('revokeAll() 后 → rejected，两个 Cookie 被删除，再调 → none 且无新 refresh 请求', async () => {
    const email = 'revoke-test@example.com'
    stub.seedUser({ email, password: 'Password1!', nickname: 'alice' })
    const tokens = stub.mintTokens(email, { accessSec: -100, refreshSec: 86400 })
    stub.revokeAll()

    const { jar } = createRecordingJar(
      `${ACCESS_COOKIE}=${tokens.accessToken}; ${REFRESH_COOKIE}=${tokens.refreshToken}`,
    )

    const coalesce = createRenewalCoalescer()

    const result1 = await renewIfNeeded({
      api: makeApi(),
      jar,
      ctx: { clientIp: null },
      nowMs: Date.now(),
      secure: false,
      coalesce,
    })
    expect(result1.kind).toBe('rejected')
    // Both cookies should be deleted from the jar
    expect(jar.get(ACCESS_COOKIE)).toBeUndefined()
    expect(jar.get(REFRESH_COOKIE)).toBeUndefined()

    const refreshCountAfterFirst = stub.requests.filter((r) => r.op === 'refresh').length

    // Second call: no cookies → none, no new refresh requests
    const result2 = await renewIfNeeded({
      api: makeApi(),
      jar,
      ctx: { clientIp: null },
      nowMs: Date.now(),
      secure: false,
      coalesce,
    })
    expect(result2.kind).toBe('none')
    expect(stub.requests.filter((r) => r.op === 'refresh').length).toBe(refreshCountAfterFirst)
  })
})

describe('登録態保持与续期 / 续期时网络失败不退出登录', () => {
  it('failAll("refresh",{network:true}) → unavailable，Cookie 原样；清除故障后 → renewed', async () => {
    const email = 'netfail-renew@example.com'
    stub.seedUser({ email, password: 'Password1!', nickname: 'alice' })
    const tokens = stub.mintTokens(email, { accessSec: -100, refreshSec: 86400 })
    stub.failAll('refresh', { network: true })

    const { jar } = createRecordingJar(
      `${ACCESS_COOKIE}=${tokens.accessToken}; ${REFRESH_COOKIE}=${tokens.refreshToken}`,
    )

    const coalesce = createRenewalCoalescer()
    const api = makeApi()

    const result1 = await renewIfNeeded({
      api,
      jar,
      ctx: { clientIp: null },
      nowMs: Date.now(),
      secure: false,
      coalesce,
    })
    expect(result1.kind).toBe('unavailable')
    // Cookies unchanged (original access and refresh are still present)
    expect(jar.get(ACCESS_COOKIE)).toBe(tokens.accessToken)
    expect(jar.get(REFRESH_COOKIE)).toBe(tokens.refreshToken)

    // Clear the fault
    stub.failAll('refresh', null)

    const result2 = await renewIfNeeded({
      api,
      jar,
      ctx: { clientIp: null },
      nowMs: Date.now(),
      secure: false,
      coalesce,
    })
    expect(result2.kind).toBe('renewed')
  })
})

describe('并发续期', () => {
  it('同一 R1 同时调两次，只发出 1 个 refresh 请求', async () => {
    const email = 'concurrent@example.com'
    stub.seedUser({ email, password: 'Password1!', nickname: 'alice' })
    const tokens = stub.mintTokens(email, { accessSec: -100, refreshSec: 86400 })

    const { jar } = createRecordingJar(
      `${ACCESS_COOKIE}=${tokens.accessToken}; ${REFRESH_COOKIE}=${tokens.refreshToken}`,
    )

    const coalesce = createRenewalCoalescer()
    const api = makeApi()
    const ctx = { clientIp: null }
    const nowMs = Date.now()

    const [result1, result2] = await Promise.all([
      renewIfNeeded({ api, jar, ctx, nowMs, secure: false, coalesce }),
      renewIfNeeded({ api, jar, ctx, nowMs, secure: false, coalesce }),
    ])

    expect(result1.kind).toBe('renewed')
    expect(result2.kind).toBe('renewed')
    expect(stub.requests.filter((r) => r.op === 'refresh')).toHaveLength(1)
  })
})

describe('认证请求来源限流 / 续期与取当前用户不带服务密钥', () => {
  it('客户端配置了密钥、ctx.clientIp 合法时，refresh 请求不带 x-service-key 与 x-trusted-client-ip', async () => {
    const email = 'keycheck@example.com'
    stub.seedUser({ email, password: 'Password1!', nickname: 'alice' })
    const tokens = stub.mintTokens(email, { accessSec: -100, refreshSec: 86400 })

    const { jar } = createRecordingJar(
      `${ACCESS_COOKIE}=${tokens.accessToken}; ${REFRESH_COOKIE}=${tokens.refreshToken}`,
    )

    const result = await renewIfNeeded({
      api: createAuthApi({ baseUrl: stub.baseUrl, serviceKey: 'K-secret-key' }),
      jar,
      ctx: { clientIp: '203.0.113.7' },
      nowMs: Date.now(),
      secure: false,
      coalesce: createRenewalCoalescer(),
    })

    expect(result.kind).toBe('renewed')
    const refreshReq = stub.requests.find((r) => r.op === 'refresh')
    expect(refreshReq?.headers['x-service-key']).toBeUndefined()
    expect(refreshReq?.headers['x-trusted-client-ip']).toBeUndefined()
  })
})
