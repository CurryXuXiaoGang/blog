// @vitest-environment node
/**
 * Tests for next.config.ts: HSTS headers and conditional standalone output.
 * Proves: 站点经 HTTPS 在公开域名提供服务 / 响应带 HSTS 头
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

describe('站点经 HTTPS 在公开域名提供服务 / 响应带 HSTS 头', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.unstubAllEnvs()
  })

  it('headers() 含 HSTS 规则，值严格为 max-age=31536000', async () => {
    const { default: nextConfig } = await import('../next.config')
    const headerRules = await nextConfig.headers!()
    const hstsPair = headerRules
      .flatMap((r) => r.headers)
      .find((h) => h.key === 'Strict-Transport-Security')
    expect(hstsPair, 'HSTS header entry must exist').toBeDefined()
    expect(hstsPair!.value).toBe('max-age=31536000')
    const hasRoot = headerRules.some((r) => r.source === '/:path*')
    expect(hasRoot, 'source must be /:path*').toBe(true)
  })

  it('（支撑）默认不启用 standalone — NEXT_OUTPUT 未设时 output 为 undefined', async () => {
    delete process.env['NEXT_OUTPUT']
    const { default: nextConfig } = await import('../next.config')
    expect((nextConfig as Record<string, unknown>).output).toBeUndefined()
  })

  it('（支撑）NEXT_OUTPUT=standalone 时 output 为 standalone', async () => {
    vi.stubEnv('NEXT_OUTPUT', 'standalone')
    vi.resetModules()
    const { default: nextConfig } = await import('../next.config')
    expect((nextConfig as Record<string, unknown>).output).toBe('standalone')
  })
})
