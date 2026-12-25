// @vitest-environment node
/**
 * Proxy unit tests: public GET requests must pass through even when
 * AUTH_API_BASE_URL is unset (spec 认证服务异常时的表现 / 公开页面不受影响).
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { proxy } from './proxy'

// Allow mutation of NODE_ENV in test environments
const env = process.env as Record<string, string | undefined>

function makeReq(
  url: string,
  method = 'GET',
  extraHeaders: Record<string, string> = {},
): NextRequest {
  return new NextRequest(url, { method, headers: extraHeaders })
}

describe('认证服务异常时的表现 / 公开页面不受影响', () => {
  beforeEach(() => {
    // Ensure AUTH_API_BASE_URL is absent for all tests in this suite.
    delete env['AUTH_API_BASE_URL']
  })

  it('AUTH_API_BASE_URL 未设置时，GET / 通过（非 403/500）', async () => {
    const res = await proxy(makeReq('http://localhost:3100/'))
    expect(res.status).not.toBe(403)
    expect(res.status).not.toBe(500)
  })

  it('AUTH_API_BASE_URL 未设置时，GET /about 通过', async () => {
    const res = await proxy(makeReq('http://localhost:3100/about'))
    expect(res.status).not.toBe(403)
    expect(res.status).not.toBe(500)
  })

  it('跨站 POST（AUTH_API_BASE_URL 未设置）仍返回 403', async () => {
    const res = await proxy(
      makeReq('http://localhost:3100/', 'POST', { origin: 'https://evil.example' }),
    )
    expect(res.status).toBe(403)
  })
})

describe('站点提供不依赖外部服务的健康检查 / 路由不依赖认证服务', () => {
  beforeEach(() => {
    delete env['AUTH_API_BASE_URL']
  })

  it('（支撑）/healthz 不依赖认证服务配置', async () => {
    // With AUTH_API_BASE_URL unset, GET /healthz must pass through without error.
    // A pass-through (NextResponse.next()) carries the x-middleware-next: 1 header.
    const res = await proxy(makeReq('http://localhost:3100/healthz'))
    expect(res.headers.get('x-middleware-next')).toBe('1')
    // No redirect or rewrite happened.
    expect(res.headers.get('location')).toBeNull()
  })
})

describe('S4 / SITE_ORIGIN 未配置时的生产环境警告', () => {
  beforeEach(() => {
    vi.resetModules()
    delete env['AUTH_API_BASE_URL']
    delete env['SITE_ORIGIN']
  })

  it('S4: production 且没有 SITE_ORIGIN 时，第一个非安全请求记录一条警告', async () => {
    const writeSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    env['NODE_ENV'] = 'production'
    delete env['SITE_ORIGIN']
    const { proxy: freshProxy } = await import('./proxy')
    const req = new NextRequest('http://localhost:3100/', {
      method: 'POST',
      headers: { origin: 'http://localhost:3000' },
    })
    await freshProxy(req)
    const calls = writeSpy.mock.calls as unknown[][]
    const siteWarnCalls = calls.filter(
      (c) => typeof c[0] === 'string' && (c[0] as string).includes('site_origin_not_configured'),
    )
    expect(siteWarnCalls.length).toBe(1)
    writeSpy.mockRestore()
  })

  it('S4: 警告只打一次（多次非安全请求）', async () => {
    const writeSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    env['NODE_ENV'] = 'production'
    delete env['SITE_ORIGIN']
    const { proxy: freshProxy } = await import('./proxy')
    const makePost = (): NextRequest =>
      new NextRequest('http://localhost:3100/', {
        method: 'POST',
        headers: { origin: 'http://localhost:3000' },
      })
    await freshProxy(makePost())
    await freshProxy(makePost())
    await freshProxy(makePost())
    const calls = writeSpy.mock.calls as unknown[][]
    const siteWarnCalls = calls.filter(
      (c) => typeof c[0] === 'string' && (c[0] as string).includes('site_origin_not_configured'),
    )
    expect(siteWarnCalls.length).toBe(1)
    writeSpy.mockRestore()
  })

  it('S4: 非 production 时不打警告', async () => {
    const writeSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    env['NODE_ENV'] = 'development'
    delete env['SITE_ORIGIN']
    const { proxy: freshProxy } = await import('./proxy')
    const req = new NextRequest('http://localhost:3100/', {
      method: 'POST',
      headers: { origin: 'http://localhost:3000' },
    })
    await freshProxy(req)
    const calls = writeSpy.mock.calls as unknown[][]
    const siteWarnCalls = calls.filter(
      (c) => typeof c[0] === 'string' && (c[0] as string).includes('site_origin_not_configured'),
    )
    expect(siteWarnCalls.length).toBe(0)
    writeSpy.mockRestore()
  })
})

describe('站点经 HTTPS 在公开域名提供服务 / 未登录访问账号页的跳转地址使用公开域名', () => {
  beforeEach(() => {
    // AUTH_API_BASE_URL is required by getServerConfig(); port 9 is unreachable
    // but no API call is made when there are no session cookies.
    env['AUTH_API_BASE_URL'] = 'http://127.0.0.1:9'
    env['SITE_ORIGIN'] = 'https://blog.curryxu.com'
  })

  afterEach(() => {
    delete env['AUTH_API_BASE_URL']
    delete env['SITE_ORIGIN']
  })

  it('未登录访问账号页的跳转地址使用公开域名', async () => {
    // Request comes in on the container's internal address; SITE_ORIGIN must
    // determine the redirect base so the Location is the public HTTPS URL.
    const res = await proxy(makeReq('http://0.0.0.0:3000/account'))
    const location = res.headers.get('location') ?? ''
    expect(location.startsWith('https://blog.curryxu.com/login?next=%2Faccount')).toBe(true)
  })
})
