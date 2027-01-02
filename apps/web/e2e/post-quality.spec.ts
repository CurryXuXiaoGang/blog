/**
 * e2e tests for phone width, accessibility and script size of the article page
 * (post-reading), plus the screenshots the owner reviews (`make e2e SCREENSHOTS=1`).
 */
import AxeBuilder from '@axe-core/playwright'
import { test, expect, type Locator, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { OWNER_SAMPLES } from './owner-samples'
import { clearPosts, compose, seedPosts, type SeedPost } from './seed'

const REQUIREMENT = '文章页手机宽度、可访问性与脚本体积'
const SCHEMES = ['light', 'dark'] as const
const SCRIPT_BUDGET = 153600
const SHOTS = 'test-results/screenshots'

const SAMPLE: SeedPost = {
  slug: 'sample',
  title: `示例：${'ASampleTitleWithoutAnySpaces'.repeat(3)}`,
  body: readFileSync(join(import.meta.dirname, 'sample-post.md'), 'utf-8'),
  publishedAt: '2026-12-20T04:00:00Z',
}

/** The sample article between an older and a newer one, so both neighbour links show. */
const WITH_NEIGHBOURS: SeedPost[] = [
  {
    slug: 'older',
    title: `示例：${'AnOlderTitleWithoutAnySpaces'.repeat(3)}`,
    publishedAt: '2026-12-12T04:00:00Z',
  },
  SAMPLE,
  { slug: 'newer', title: '示例：更新的一篇', publishedAt: '2026-12-27T04:00:00Z' },
]

/** Posts 1 to n, a day apart; post n is the newest. */
function numbered(n: number): SeedPost[] {
  return Array.from({ length: n }, (_, i) => ({
    slug: `post-${i + 1}`,
    title: `示例：第 ${i + 1} 篇`,
    publishedAt: new Date(Date.UTC(2026, 10, 1 + i)).toISOString(),
  }))
}

test.afterEach(() => clearPosts())

/** Opens a page, hydrated. */
async function open(page: Page, path: string, width: number): Promise<void> {
  await page.setViewportSize({ width, height: 800 })
  await page.goto(path, { waitUntil: 'networkidle' })
}

const hasNoHorizontalScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)

async function seriousViolations(page: Page): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page }).analyze()
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => v.id)
}

// ─── 320px 与无障碍 ────────────────────────────────────────────────────────────

for (const scheme of SCHEMES) {
  test(`${REQUIREMENT} / 320px 与无障碍 — ${scheme}`, async ({ page }) => {
    seedPosts(WITH_NEIGHBOURS)
    await page.emulateMedia({ colorScheme: scheme })
    await open(page, '/posts/sample/', 320)

    // The sample really holds what the scenario names.
    await expect(page.locator('h1')).toHaveText(SAMPLE.title)
    await expect(page.locator('pre')).toHaveCount(3)
    await expect(page.locator('th')).toHaveCount(8)
    const table = page.getByRole('group', { name: '表格' })
    expect(await table.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true)

    expect(await hasNoHorizontalScroll(page)).toBe(true)
    expect(await seriousViolations(page)).toEqual([])

    // The open table of contents is part of the page too.
    await page.locator('main [data-toc="inline"] summary').click()
    expect(await hasNoHorizontalScroll(page)).toBe(true)
    expect(await seriousViolations(page)).toEqual([])
  })
}

// ─── 脚本体积 ──────────────────────────────────────────────────────────────────

test(`${REQUIREMENT} / 脚本体积`, async ({ request }) => {
  seedPosts(WITH_NEIGHBOURS)
  const response = await request.get('/posts/sample/')
  expect(response.status()).toBe(200)
  const html = await response.text()
  // The sample's author can be followed, so the numbers include the button of the author card.
  expect(html).toContain('data-follow="curry"')

  const sources = [...html.matchAll(/<script\b[^>]*>/g)]
    .map(([tag]) => tag)
    .filter((tag) => !/\snomodule\b/i.test(tag))
    .flatMap((tag) => /\ssrc="([^"]+)"/.exec(tag)?.[1] ?? [])
  expect(sources.length).toBeGreaterThan(0)

  let total = 0
  for (const source of sources) {
    const script = await request.get(source)
    expect(script.status(), source).toBe(200)
    total += gzipSync(await script.body()).length
  }
  console.log(`post page scripts: ${total} bytes gzipped in ${sources.length} files`)
  test.info().annotations.push({ type: 'script-bytes', description: String(total) })
  expect(total).toBeLessThanOrEqual(SCRIPT_BUDGET)
})

// ─── 可点控件高度（docs/baseline/design.md §7：移动端按 44×44） ─────────────────

async function expectTappable(controls: Locator, count: number): Promise<void> {
  await expect(controls).toHaveCount(count)
  for (const control of await controls.all()) {
    const box = await control.boundingBox()
    expect.soft(box?.height, await control.innerText()).toBeGreaterThanOrEqual(44)
  }
}

test(`${REQUIREMENT} / 手机上复制按钮与目录不小于 44px`, async ({ page }) => {
  seedPosts(WITH_NEIGHBOURS)
  await open(page, '/posts/sample/', 375)

  await expectTappable(page.getByRole('button', { name: '复制' }), 3)
  const toc = page.locator('main [data-toc="inline"]')
  await expectTappable(toc.locator('summary'), 1)
  await toc.locator('summary').click()
  await expectTappable(toc.getByRole('link'), 4)
})

test(`${REQUIREMENT} / 手机上分页链接不小于 44px`, async ({ page }) => {
  seedPosts(numbered(21))
  await open(page, '/?page=2', 375)

  await expectTappable(page.getByRole('navigation', { name: '分页' }).getByRole('link'), 2)
})

test(`${REQUIREMENT} / 手机上「重试」链接不小于 44px`, async ({ page }) => {
  // Stopping and restarting a container, with its health check, takes a while.
  test.setTimeout(120_000)
  compose(['stop', 'api'])
  try {
    for (const path of ['/', '/posts/sample/']) {
      await open(page, path, 375)
      await expectTappable(page.getByRole('main').getByRole('link', { name: '重试' }), 1)
    }
  } finally {
    compose(['up', '-d', '--wait', 'api'])
  }
})

test(`${REQUIREMENT} / 手机上列表标题与上下篇链接不小于 44px`, async ({ page }) => {
  seedPosts(WITH_NEIGHBOURS)
  await open(page, '/', 375)
  await expectTappable(page.getByRole('main').getByRole('heading').getByRole('link'), 3)

  await open(page, '/posts/sample/', 375)
  await expectTappable(
    page.getByRole('navigation', { name: '上一篇与下一篇' }).getByRole('link'),
    2,
  )
})

// ─── 给 owner 看的截图 ─────────────────────────────────────────────────────────

test.describe('截图', () => {
  test.skip(!process.env['SCREENSHOTS'], '只在 SCREENSHOTS=1 时生成')

  async function shoot(page: Page, path: string, name: string, width: number): Promise<void> {
    await open(page, path, width)
    await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true })
  }

  for (const scheme of SCHEMES) {
    test(`截图 / 手机宽度 — ${scheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme })
      clearPosts()
      await page.goto('/')
      await expect(page.getByText('还没有文章')).toBeVisible()
      for (const width of [320, 375]) {
        await shoot(page, '/', `home-empty-${width}-${scheme}`, width)
      }
      seedPosts(WITH_NEIGHBOURS)
      for (const width of [320, 375]) {
        await shoot(page, '/', `home-${width}-${scheme}`, width)
        await shoot(page, '/posts/sample/', `article-${width}-${scheme}`, width)
      }
    })
  }

  test('截图 / 桌面宽度', async ({ page }) => {
    seedPosts(WITH_NEIGHBOURS)
    await shoot(page, '/', 'home-1280-light', 1280)
    await shoot(page, '/posts/sample/', 'article-1280-light', 1280)
  })

  // The owner's set: the mockup's sample articles, at twice the pixel density.
  test.describe('给 owner 的样图对照', () => {
    test.use({ deviceScaleFactor: 2 })

    test('截图 / 样图文章', async ({ page }) => {
      clearPosts()
      await page.goto('/')
      await expect(page.getByText('还没有文章')).toBeVisible()
      await shoot(page, '/', 'owner/home-empty-375-light', 375)

      seedPosts(OWNER_SAMPLES)
      for (const [width, scheme] of [
        [375, 'light'],
        [375, 'dark'],
        [1280, 'light'],
      ] as const) {
        await page.emulateMedia({ colorScheme: scheme })
        await shoot(page, '/', `owner/home-${width}-${scheme}`, width)
        await shoot(page, '/posts/hosting-cost/', `owner/article-${width}-${scheme}`, width)
      }

      // Older samples, enough for a second page, so that the page links show.
      seedPosts(numbered(8))
      await page.emulateMedia({ colorScheme: 'light' })
      await shoot(page, '/', 'owner/home-pages-375-light', 375)
    })
  })
})
