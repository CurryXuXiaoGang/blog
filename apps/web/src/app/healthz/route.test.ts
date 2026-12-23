// @vitest-environment node
/**
 * Unit tests for /healthz route handler.
 * Proves: 站点提供不依赖外部服务的健康检查
 */

import { describe, it, expect, vi, afterEach } from 'vitest'
import { GET } from './route'

describe('站点提供不依赖外部服务的健康检查', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('健康检查返回成功', async () => {
    const res = GET()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ status: 'ok' })
    expect(res.headers.get('Cache-Control')).toBe('no-store')
  })

  it('「我的秘书」不可用时健康检查仍成功', async () => {
    // Use a local spy so we never reference the `fetch` global directly (lint rule).
    const fetchSpy = vi.fn(() => {
      throw new Error('unreachable')
    })
    vi.stubGlobal('fetch', fetchSpy)
    const res = GET()
    // The route must not call any network API.
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(res.status).toBe(200)
  })
})
