// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('next/headers', () => ({
  cookies: vi.fn(),
  headers: vi.fn(),
}))

import { headers, cookies } from 'next/headers'
import type { ReadonlyHeaders } from 'next/dist/server/web/spec-extension/adapters/headers'
import type { ReadonlyRequestCookies } from 'next/dist/server/web/spec-extension/adapters/request-cookies'

// Helpers to build minimal mocks without 'any'
function makeHeadersMock(values: Record<string, string>): ReadonlyHeaders {
  return {
    get: (name: string) => values[name.toLowerCase()] ?? null,
  } as unknown as ReadonlyHeaders
}

function makeCookiesMock(values: Record<string, string>): ReadonlyRequestCookies {
  return {
    get: (name: string) => {
      const v = values[name]
      return v !== undefined ? { name, value: v } : undefined
    },
    set: vi.fn(),
    delete: vi.fn(),
  } as unknown as ReadonlyRequestCookies
}

const env = process.env as Record<string, string | undefined>

beforeEach(() => {
  env['AUTH_API_BASE_URL'] = 'http://127.0.0.1:4101/api'
  env['SITE_ORIGIN'] = 'http://localhost:3100'
  env['TRUSTED_PROXY_HOPS'] = '1'
})

describe('getCallContext', () => {
  it('认证请求来源限流 / 转发访客自己的来源地址：x-forwarded-for 与跳数 1 得出 clientIp', async () => {
    vi.mocked(headers).mockResolvedValue(
      makeHeadersMock({ 'x-forwarded-for': '198.51.100.9, 203.0.113.7' }),
    )
    const { getCallContext } = await import('./next')
    const ctx = await getCallContext()
    expect(ctx.clientIp).toBe('203.0.113.7')
  })

  it('x-forwarded-for 缺失时 clientIp 为 null', async () => {
    vi.mocked(headers).mockResolvedValue(makeHeadersMock({}))
    const { getCallContext } = await import('./next')
    const ctx = await getCallContext()
    expect(ctx.clientIp).toBeNull()
  })
})

describe('rejectIfCrossSite', () => {
  it('跨站写请求被拒绝：evil Origin 返回 ok: false', async () => {
    vi.mocked(headers).mockResolvedValue(makeHeadersMock({ origin: 'https://evil.example' }))
    const { rejectIfCrossSite } = await import('./next')
    const result = await rejectIfCrossSite()
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.message).toBe('请求来源不被允许，请刷新页面后重试')
    }
  })

  it('同源请求返回 ok: true', async () => {
    vi.mocked(headers).mockResolvedValue(makeHeadersMock({ origin: 'http://localhost:3100' }))
    const { rejectIfCrossSite } = await import('./next')
    const result = await rejectIfCrossSite()
    expect(result.ok).toBe(true)
  })
})

describe('getNextCookieJar', () => {
  it('get 返回 Cookie 值', async () => {
    vi.mocked(cookies).mockResolvedValue(makeCookiesMock({ cx_access_token: 'tok123' }))
    const { getNextCookieJar } = await import('./next')
    const jar = await getNextCookieJar()
    expect(jar.get('cx_access_token')).toBe('tok123')
  })

  it('Cookie 不存在时 get 返回 undefined', async () => {
    vi.mocked(cookies).mockResolvedValue(makeCookiesMock({}))
    const { getNextCookieJar } = await import('./next')
    const jar = await getNextCookieJar()
    expect(jar.get('cx_access_token')).toBeUndefined()
  })
})
