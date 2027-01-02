// @vitest-environment node
/**
 * Tests for next.config.ts: HSTS headers and conditional standalone output.
 * Proves: 站点经 HTTPS 提供服务 / 响应带 HSTS 头
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

describe('站点经 HTTPS 提供服务 / 响应带 HSTS 头', () => {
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

describe('博客后端经站点域名访问', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.unstubAllEnvs()
  })

  const rules = (origin: string) => [
    { source: '/api/v1/:path*', destination: `${origin}/api/v1/:path*` },
    { source: '/api/readyz', destination: `${origin}/readyz` },
    { source: '/media/:name', destination: `${origin}/api/v1/media/:name` },
    { source: '/sitemap.xml', destination: `${origin}/api/v1/sitemap.xml` },
    { source: '/feed.xml', destination: `${origin}/api/v1/feed.xml` },
  ]

  it('博客后端经站点域名访问__缺省转给任务内的后端', async () => {
    vi.stubEnv('API_INTERNAL_URL', undefined)
    const { default: nextConfig } = await import('../next.config')
    expect(await nextConfig.rewrites!()).toEqual(rules('http://127.0.0.1:8000'))
  })

  it('博客后端经站点域名访问__设了 API_INTERNAL_URL 时转给它', async () => {
    vi.stubEnv('API_INTERNAL_URL', 'http://127.0.0.1:8100')
    const { default: nextConfig } = await import('../next.config')
    expect(await nextConfig.rewrites!()).toEqual(rules('http://127.0.0.1:8100'))
  })
})

describe('写作页面与 /me 不许被嵌入', () => {
  beforeEach(() => {
    vi.resetModules()
  })

  it('写作页面与 /me 不许被嵌入__只有它们带 frame-ancestors', async () => {
    const { default: nextConfig } = await import('../next.config')
    const rules = await nextConfig.headers!()
    const framed = rules.filter((rule) =>
      rule.headers.some((header) => header.key === 'Content-Security-Policy'),
    )

    expect(framed).toEqual(
      [
        '/write',
        '/write/edit',
        '/write/images',
        '/write/profile',
        '/write/data',
        '/me',
        '/following',
      ].map((source) => ({
        source,
        headers: [{ key: 'Content-Security-Policy', value: "frame-ancestors 'none'" }],
      })),
    )
  })
})

describe('站点日志不记请求地址的查询串', () => {
  // The image optimiser logs the address in its `url` parameter, which has no '?' to cut at.
  it('站点日志不记请求地址的查询串__关掉图片优化端点', async () => {
    const { default: nextConfig } = await import('../next.config')
    expect(nextConfig.images?.unoptimized).toBe(true)
  })
})

describe('元信息直接在页头', () => {
  it('元信息直接在页头__名单之外的抓取程序也不走流式', async () => {
    const { default: nextConfig } = await import('../next.config')
    expect(nextConfig.htmlLimitedBots).toBeInstanceOf(RegExp)
    expect('UnknownBot/1.0').toMatch(nextConfig.htmlLimitedBots!)
  })

  const IPHONE =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148'

  it.each([
    ['微信', `${IPHONE} MicroMessenger/8.0.44(0x18002c2f) NetType/WIFI Language/zh_CN`],
    ['飞书 Lark', `${IPHONE} Lark/7.9.8 LarkLocale/en_US`],
    ['飞书 Feishu', `${IPHONE} Feishu/7.9.8 LarkLocale/zh_CN`],
  ])('元信息直接在页头__%s 的 User-Agent 不走流式', async (_, userAgent) => {
    const { default: nextConfig } = await import('../next.config')
    expect(userAgent).toMatch(nextConfig.htmlLimitedBots!)
  })
})
