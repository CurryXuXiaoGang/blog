/**
 * e2e tests for the most read ranking (post-listing / 排行榜; seo-metadata). With the switch off
 * and with a list that cannot be read it is proved by src/app/ranking/page.test.tsx: the suite
 * runs with views switched on.
 */
import AxeBuilder from '@axe-core/playwright'
import { test, expect, type Page } from '@playwright/test'
import { clearPosts, seedPosts, setViews, type SeedPost } from './seed'
import { expectNoOverlap, expectTapTarget } from './tap'

const SITE = 'https://blog.curryxu.com'

/** Posts 1 to n, a day apart; post n is the newest. */
function numbered(n: number): SeedPost[] {
  return Array.from({ length: n }, (_, i) => ({
    slug: `post-${i + 1}`,
    title: `文章 ${i + 1}`,
    publishedAt: new Date(Date.UTC(2026, 10, 1 + i)).toISOString(),
  }))
}

/** `views[i]` for post i + 1. */
function seedRead(posts: SeedPost[], views: number[]): void {
  seedPosts(posts)
  views.forEach((n, i) => setViews(posts[i]!.slug, n))
}

const listCard = (page: Page) => page.locator('main section')
const items = (page: Page) => listCard(page).getByRole('listitem')
const ranks = (page: Page) => items(page).locator(':scope > span')
const titleLinks = (page: Page) => items(page).getByRole('heading').getByRole('link')

const hasNoHorizontalScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)

test.afterEach(() => clearPosts())

test('排行榜 / 名次：跨页连续，阅读量相同的发布晚的在前', async ({ page }) => {
  // Posts 3 and 4 were read the same number of times.
  seedRead(numbered(12), [120, 110, 100, 100, 80, 70, 60, 50, 40, 30, 20, 10])
  await page.goto('/ranking')

  const order = [1, 2, 4, 3, 5, 6, 7, 8, 9, 10].map((n) => `文章 ${n}`)
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('排行榜')
  await expect(titleLinks(page)).toHaveText(order)
  await expect(ranks(page)).toHaveText(Array.from({ length: 10 }, (_, i) => `${i + 1}`))
  const current = page.getByRole('navigation', { name: '分类' }).locator('[aria-current="page"]')
  await expect(current).toHaveText('排行榜')

  await page.getByRole('link', { name: '下一页' }).click()

  await expect(page).toHaveURL('/ranking?page=2')
  await expect(ranks(page)).toHaveText(['11', '12'])
  await expect(titleLinks(page)).toHaveText(['文章 11', '文章 12'])
})

test('排行榜 / 还没人读过', async ({ page, request }) => {
  seedPosts(numbered(2))
  const response = await page.goto('/ranking')

  expect(response?.status()).toBe(200)
  await expect(listCard(page).getByText('还没有阅读记录')).toBeVisible()
  await expect(items(page)).toHaveCount(0)
  expect((await request.get('/ranking?page=2')).status()).toBe(404)
})

test('排行榜与最热的元信息 / 规范地址与分享字段；站点地图不列出', async ({ page, request }) => {
  seedRead(
    numbered(11),
    Array.from({ length: 11 }, (_, i) => i + 1),
  )
  for (const [path, canonical] of [
    ['/ranking?page=1', `${SITE}/ranking`],
    ['/ranking?page=2', `${SITE}/ranking?page=2`],
  ] as const) {
    await page.goto(path)
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', canonical)
    await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', canonical)
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', '排行榜')
    await expect(page.locator('meta[name="robots"]')).toHaveCount(0)
  }

  const sitemap = await (await request.get('/sitemap.xml')).text()
  expect(sitemap).toContain('/posts/post-1/')
  expect(sitemap).not.toMatch(/\/ranking|sort=/)
})

for (const [locale, heading] of [
  ['zh-CN', '排行榜'],
  ['en-US', 'Most read'],
] as const) {
  test.describe(`排行榜 / 页头、英文与无障碍 ${locale}`, () => {
    test.use({ locale })

    for (const width of [320, 1280]) {
      for (const scheme of ['light', 'dark'] as const) {
        test(`${width}px、${scheme}`, async ({ page }) => {
          const titles = [`${'a'.repeat(80)}`, 'Second', 'Third', 'Fourth']
          seedRead(
            numbered(4).map((post, i) => ({ ...post, title: titles[i]!, summary: 'summary' })),
            [40, 30, 20, 10],
          )
          await page.setViewportSize({ width, height: 800 })
          await page.emulateMedia({ colorScheme: scheme })
          await page.goto('/ranking')

          await expect(page.getByRole('heading', { level: 2 })).toHaveText(heading)
          await expect(page).toHaveTitle(`${heading} · curryxu`)
          await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
            'href',
            `${SITE}/ranking`,
          )
          await expect(page.locator('meta[name="robots"]')).toHaveCount(0)
          await expect(ranks(page)).toHaveText(['1', '2', '3', '4'])
          // The top three stand out; the fourth does not.
          const colours = await ranks(page).evaluateAll((all) =>
            all.map((el) => getComputedStyle(el).color),
          )
          expect(new Set(colours.slice(0, 3)).size).toBe(1)
          expect(colours[3]).not.toBe(colours[0])
          if (locale === 'en-US') {
            expect(await page.locator('main').innerText()).not.toMatch(/[\u3000-\u9fff]/)
          }
          expect(await hasNoHorizontalScroll(page)).toBe(true)

          for (const item of await items(page).all()) {
            const title = item.getByRole('heading').getByRole('link')
            const byline = item.getByRole('link', { name: 'curry' })
            if (width < 1024) {
              await expectTapTarget(page, title)
              await expectTapTarget(page, byline)
            }
            await expectNoOverlap(title, byline)
          }

          const { violations } = await new AxeBuilder({ page }).analyze()
          expect(
            violations.filter((v) => v.impact === 'serious' || v.impact === 'critical'),
          ).toEqual([])
        })
      }
    }
  })
}

test('排行榜 / 键盘能走到标题链接', async ({ page }) => {
  seedRead(numbered(1), [1])
  await page.goto('/ranking')
  const title = titleLinks(page)
  await expect(title).toHaveText('文章 1')

  // Not a count of the stops before it: the header and the categories have their own specs.
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('Tab')
    if (await title.evaluate((el) => el === document.activeElement)) break
  }
  await expect(title).toBeFocused()
  await expect(title).toHaveCSS('text-decoration-line', 'underline')
})
