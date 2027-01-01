/**
 * What crawlers and feed readers get from the site (seo-metadata, feeds). Only the HTML and the
 * HTTP answers are read: no script runs for them.
 */
import AxeBuilder from '@axe-core/playwright'
import { test, expect } from '@playwright/test'
import { signIn } from './auth'
import { screenshot } from './image-samples'
import {
  clearAuthors,
  clearMedia,
  clearPosts,
  clearWorkingCopies,
  compose,
  seedAuthor,
  seedPosts,
} from './seed'

const UNKNOWN_BOT = { 'User-Agent': 'UnknownBot/1.0' }
const PUBLISHED_AT = '2026-12-20T04:00:00Z'
const SHELLS = [
  { path: '/sitemap.xml', type: 'application/xml; charset=utf-8' },
  { path: '/feed.xml', type: 'application/atom+xml; charset=utf-8' },
]

test.afterEach(() => clearPosts())

/** What a crawler that runs no script has read by the time the head ends. */
function headOf(html: string): string {
  expect(html).toContain('</head>')
  return html.slice(0, html.indexOf('</head>'))
}

/** The content of the share field `property`, as written in the HTML. */
const shared = (html: string, property: string) =>
  new RegExp(`<meta property="${property}" content="([^"]*)"`).exec(html)?.[1]

// ─── 元信息直接在页头 ──────────────────────────────────────────────────────────

test('元信息直接在页头 / 名单之外的抓取程序', async ({ request }) => {
  seedPosts([{ slug: 'a', title: '第一篇', publishedAt: PUBLISHED_AT }])

  const response = await request.get('/posts/a/', { headers: UNKNOWN_BOT })
  const html = await response.text()

  expect(response.status()).toBe(200)
  const head = headOf(html)
  expect(head).toContain('<title>第一篇</title>')
  expect(head).toContain('<meta name="description" content="第一篇的摘要"')
  expect(head).toMatch(/<link rel="canonical" href="[^"]+\/posts\/a\/"/)
  expect(shared(head, 'og:title')).toBe('第一篇')
  expect(shared(head, 'og:image')).toMatch(/^http.+\/og-default\.png$/)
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

// ─── 订阅发现 ──────────────────────────────────────────────────────────────────

test('订阅发现与页脚链接 / 发现链接', async ({ request, baseURL }) => {
  seedPosts([{ slug: 'a', title: '第一篇', publishedAt: PUBLISHED_AT }])
  const paths = ['/', '/posts/a/', '/tags', '/archive', '/search', '/subscribe', '/no-such-page']

  for (const path of paths) {
    const response = await request.get(path, { headers: UNKNOWN_BOT })
    expect(response.status(), path).toBe(path === '/no-such-page' ? 404 : 200)
    const links = headOf(await response.text()).match(/<link [^>]*application\/atom\+xml[^>]*>/g)
    expect(links, path).toHaveLength(1)
    expect(links![0], path).toContain('rel="alternate"')
    expect(links![0], path).toContain('type="application/atom+xml"')
    expect(links![0], path).toContain(`href="${baseURL}/feed.xml"`)
  }
})

// ─── 分享图 ────────────────────────────────────────────────────────────────────

test.describe('分享图的选择 / 图片可匿名读取', () => {
  test.beforeEach(async ({ context }) => {
    clearWorkingCopies()
    clearMedia()
    await signIn(context, 'author')
  })

  test.afterEach(() => {
    clearWorkingCopies()
    clearMedia()
  })

  // `request` carries none of the page's cookies.
  test('文章的图与默认图', async ({ page, request, baseURL }) => {
    await page.goto('/write/edit', { waitUntil: 'networkidle' })
    await page.locator('input[type="file"]').setInputFiles(await screenshot(page, 1200, 800))
    await expect(page.getByRole('list', { name: '插入的图片' })).toContainText('已传好')
    const body = await page.getByRole('textbox', { name: '正文（Markdown）' }).inputValue()
    const address = /\/media\/[^)]+/.exec(body)![0]
    seedPosts([
      { slug: 'pictured', title: '有图', body: `![示意图](${address})`, publishedAt: PUBLISHED_AT },
      { slug: 'plain', title: '没图', publishedAt: PUBLISHED_AT },
    ])

    for (const [slug, image] of [
      ['pictured', `${baseURL}${address}`],
      ['plain', `${baseURL}/og-default.png`],
    ] as const) {
      const html = await (await request.get(`/posts/${slug}/`)).text()
      const url = shared(headOf(html), 'og:image')
      expect(url, slug).toBe(image)
      const response = await request.get(url!)
      expect(response.status(), slug).toBe(200)
      expect(response.headers()['content-type'], slug).toMatch(/^image\/(jpeg|png)$/)
    }
  })
})

// ─── 文章结构化数据 ────────────────────────────────────────────────────────────

test('文章结构化数据 / 字段取值', async ({ request, baseURL }) => {
  seedPosts([{ slug: 'a', title: '第一篇', summary: '这是摘要', publishedAt: PUBLISHED_AT }])

  const html = await (await request.get('/posts/a/')).text()
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)]

  expect(blocks).toHaveLength(1)
  expect(JSON.parse(blocks[0]![1]!)).toMatchObject({
    '@type': 'BlogPosting',
    headline: '第一篇',
    description: '这是摘要',
    inLanguage: 'zh-CN',
    author: { '@type': 'Person', name: 'curry', url: `${baseURL}/authors/curry/` },
    image: shared(html, 'og:image'),
    mainEntityOfPage: /<link rel="canonical" href="([^"]+)"/.exec(html)![1],
  })
})

// ─── 站点地图与订阅源的内容，经站点 ────────────────────────────────────────────

test('站点地图与订阅源 经站点 / 含已发布文章，不含草稿', async ({ request, baseURL }) => {
  seedPosts([
    { slug: 'public-one', title: '公开的一篇', publishedAt: PUBLISHED_AT },
    { slug: 'secret-draft', title: '没发布的草稿', status: 'draft' },
  ])

  for (const { path, type } of SHELLS) {
    const response = await request.get(path)
    expect(response.status(), path).toBe(200)
    expect(response.headers()['content-type'], path).toBe(type)
    const xml = await response.text()
    expect(xml, path).toContain(`${baseURL}/posts/public-one/`)
    expect(xml, path).not.toContain('secret-draft')
    expect(xml, path).not.toContain('没发布的草稿')
  }
})

test.describe('开关开启时的作者', () => {
  test.beforeEach(() => {
    seedAuthor({ userId: 'e2e-author-linyi', handle: 'linyi', name: '林一' })
    seedPosts([
      { slug: 'own', title: '站长的一篇', publishedAt: PUBLISHED_AT },
      { slug: 'lin', title: '林一的一篇', publishedAt: PUBLISHED_AT, userId: 'e2e-author-linyi' },
    ])
  })
  test.afterEach(() => clearAuthors())

  test('站点地图 / 作者主页', async ({ request, baseURL }) => {
    const xml = await (await request.get('/sitemap.xml')).text()
    const addresses = [...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map((match) => match[1])

    expect(addresses.sort()).toEqual(
      ['/', '/authors/curry/', '/authors/linyi/', '/posts/lin/', '/posts/own/'].map(
        (path) => `${baseURL}${path}`,
      ),
    )
    expect(xml).not.toContain('e2e-author')
  })

  test('订阅源内容 / 别的作者的条目', async ({ request }) => {
    const xml = await (await request.get('/feed.xml')).text()
    const entries = xml.split('<entry ').slice(1)
    const authorOf = (slug: string) =>
      /<author>\s*<name>([^<]*)<\/name>/.exec(
        entries.find((entry) => entry.includes(`/posts/${slug}/`))!,
      )?.[1]

    expect([authorOf('own'), authorOf('lin')]).toEqual(['curry', '林一'])
    expect(xml).not.toContain('e2e-author')
  })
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

test('爬虫规则文件 / 内容；爬虫规则文件 / 不挡需要读到的页面与图片', async ({ request }) => {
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
