/**
 * What crawlers and feed readers get from the site (seo-metadata, feeds). Only the HTML and the
 * HTTP answers are read: no script runs for them.
 */
import AxeBuilder from '@axe-core/playwright'
import { test, expect } from '@playwright/test'
import { clearPosts, compose, seedPosts } from './seed'

const UNKNOWN_BOT = { 'User-Agent': 'UnknownBot/1.0' }
const PUBLISHED_AT = '2026-12-20T04:00:00Z'
const SHELLS = [
  { path: '/sitemap.xml', type: 'application/xml; charset=utf-8' },
  { path: '/feed.xml', type: 'application/atom+xml; charset=utf-8' },
]

test.afterEach(() => clearPosts())

// ─── 元信息直接在页头 ──────────────────────────────────────────────────────────

test('元信息直接在页头 / 名单之外的抓取程序', async ({ request }) => {
  seedPosts([{ slug: 'a', title: '第一篇', publishedAt: PUBLISHED_AT }])

  const response = await request.get('/posts/a/', { headers: UNKNOWN_BOT })
  const html = await response.text()

  expect(response.status()).toBe(200)
  expect(html).toContain('</head>')
  expect(html.slice(0, html.indexOf('</head>'))).toContain('<title>第一篇</title>')
})

test('元信息直接在页头 / 状态码不变', async ({ request }) => {
  // Stopping and restarting a container, with its health check, takes a while.
  test.setTimeout(120_000)
  seedPosts([{ slug: 'a', title: '读不出来', publishedAt: PUBLISHED_AT }])
  const status = async (path: string) =>
    (await request.get(path, { headers: UNKNOWN_BOT, maxRedirects: 0 })).status()

  expect(await status('/posts/never-existed/')).toBe(404)

  compose(['stop', 'api'])
  try {
    expect(await status('/posts/a/')).toBe(503)
    for (const { path } of SHELLS) {
      expect(await status(path), path).toBeGreaterThanOrEqual(500)
    }
  } finally {
    compose(['up', '-d', '--wait', 'api'])
  }
})

// ─── 站点地图与订阅源的缓存与限流，经站点 ──────────────────────────────────────

for (const { path, type } of SHELLS) {
  test(`缓存与限流 经站点 / 条件请求与 HEAD ${path}`, async ({ request }) => {
    const first = await request.get(path)
    expect(first.status()).toBe(200)
    expect(first.headers()['content-type']).toBe(type)
    expect(first.headers()['cache-control']).toBe('no-cache')
    const etag = first.headers()['etag']
    expect(etag).toBeTruthy()

    const again = await request.get(path, { headers: { 'If-None-Match': etag! } })
    expect(again.status()).toBe(304)
    expect(again.headers()['etag']).toBe(etag)

    const head = await request.head(path)
    expect(head.status()).toBe(200)
    expect(head.headers()['etag']).toBe(etag)
    expect((await head.body()).length).toBe(0)
  })
}

// ─── 爬虫规则文件 ──────────────────────────────────────────────────────────────

test('爬虫规则文件 / 内容', async ({ request }) => {
  const response = await request.get('/robots.txt')

  expect(response.status()).toBe(200)
  expect(response.headers()['content-type']).toMatch(/^text\/plain/)
  const lines = (await response.text()).split('\n').filter((line) => line.trim() !== '')
  expect(lines).toEqual([
    'User-agent: *',
    'Disallow: /api/',
    'Sitemap: https://blog.curryxu.com/sitemap.xml',
  ])
})

// ─── 订阅说明页 ────────────────────────────────────────────────────────────────

test.describe('订阅说明页 / 没有脚本', () => {
  test.use({ javaScriptEnabled: false })

  test('地址与链接可见，没有复制按钮', async ({ page, baseURL }) => {
    await page.goto('/subscribe')
    const main = page.getByRole('main')

    await expect(main.getByText(`${baseURL}/feed.xml`, { exact: true })).toBeVisible()
    await expect(main.getByRole('link', { name: '打开订阅源' })).toHaveAttribute(
      'href',
      '/feed.xml',
    )
    await expect(main.getByRole('button')).toHaveCount(0)
  })
})

test.describe('订阅说明页 / 手机宽度下的复制按钮', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('高度不小于 44px', async ({ page }) => {
    await page.goto('/subscribe')
    const button = page.getByRole('main').getByRole('button', { name: '复制' })
    await expect(button).toBeVisible()
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  })
})

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`订阅说明页 / 窄屏与可访问性 ${colorScheme}`, () => {
    test.use({ colorScheme, viewport: { width: 320, height: 640 } })

    test('没有横向滚动条，axe 无 serious / critical 问题', async ({ page }) => {
      await page.goto('/subscribe')
      await expect(page.getByRole('main').getByRole('button', { name: '复制' })).toBeVisible()
      const { scrollWidth, clientWidth } = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }))
      expect(scrollWidth, '页面出现横向滚动').toBeLessThanOrEqual(clientWidth)
      const { violations } = await new AxeBuilder({ page }).analyze()
      const bad = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
      expect(bad.map((v) => v.id)).toEqual([])
    })
  })
}

// Last in this file: it uses up the minute that both addresses share.
test('缓存与限流 经站点 / 超过限额', async ({ page, request }) => {
  test.setTimeout(150_000)
  let response = await request.get('/feed.xml')
  for (let sent = 1; sent <= 120 && response.status() === 200; sent += 1) {
    response = await request.get('/feed.xml')
  }

  expect(response.status()).toBe(429)
  const seconds = Number(response.headers()['retry-after'])
  expect(Number.isInteger(seconds)).toBe(true)
  expect(seconds).toBeGreaterThanOrEqual(1)
  expect(seconds).toBeLessThanOrEqual(60)
  expect(response.headers()['cache-control']).toBe('no-store')

  // So that whatever runs next is not refused.
  await page.waitForTimeout(seconds * 1000)
})
