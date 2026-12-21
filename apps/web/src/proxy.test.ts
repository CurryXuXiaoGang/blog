// @vitest-environment node
/**
 * Proxy unit tests: public GET requests must pass through even when
 * AUTH_API_BASE_URL is unset (spec 认证服务异常时的表现 / 公开页面不受影响).
 */

import { describe, it, expect, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { proxy } from './proxy'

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
    delete process.env['AUTH_API_BASE_URL']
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
