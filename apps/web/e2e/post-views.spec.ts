/**
 * e2e tests for the view count on the article page (post-views). scripts/e2e.sh switches it on.
 */
import AxeBuilder from '@axe-core/playwright'
import { test, expect, type APIRequestContext, type Page } from '@playwright/test'
import { clearPosts, seedPosts, setViews } from './seed'

test.afterEach(() => clearPosts())

function seed(views: number): void {
  seedPosts([{ slug: 'a', title: '示例', body: '一段正文。', publishedAt: '2026-12-20T04:00:00Z' }])
  setViews('a', views)
}

const stored = async (request: APIRequestContext) =>
  ((await (await request.get('/api/v1/posts/a/stats')).json()) as { views: number }).views

/** The count sent by the page: resolves with the status of the answer. */
const counted = (page: Page) =>
  page
    .waitForResponse(
      (response) =>
        response.url().endsWith('/api/v1/posts/a/views') && response.request().method() === 'POST',
    )
    .then((response) => response.status())

test('阅读量默认关闭 / 打开开关：文章页显示阅读量，中英两种', async ({
  page,
  context,
  baseURL,
}) => {
  seed(1234)
  await page.goto('/posts/a/')
  await expect(page.getByRole('article').getByText('阅读 1,234', { exact: true })).toBeVisible()

  await context.addCookies([{ name: 'blog_lang', value: 'en', url: baseURL! }])
  await page.reload()
  await expect(page.getByRole('article').getByText('1,234 views', { exact: true })).toBeVisible()
})

test('停留后计一次阅读 / 停留满 5 秒：重新载入后加 1，不留标识', async ({ page, context }) => {
  seed(10)
  const answer = counted(page)
  await page.goto('/posts/a/')
  await expect(page.getByText('阅读 10', { exact: true })).toBeVisible()
  await page.waitForTimeout(6000)
  expect(await answer).toBe(204)

  await page.reload()
  await expect(page.getByText('阅读 11', { exact: true })).toBeVisible()

  const kept = await page.evaluate(() => ({
    local: Object.keys(localStorage),
    session: Object.keys(sessionStorage),
  }))
  expect(kept).toEqual({ local: [], session: [] })
  expect((await context.cookies()).filter(({ name }) => name !== 'blog_lang')).toEqual([])
})

test('停留后计一次阅读 / 不足 5 秒就离开：不发计数', async ({ page, request }) => {
  seed(10)
  const sent: string[] = []
  page.on('request', (r) => r.method() === 'POST' && sent.push(r.url()))
  await page.goto('/posts/a/')
  await expect(page.getByText('阅读 10', { exact: true })).toBeVisible()
  await page.waitForTimeout(3000)
  await page.goto('about:blank')
  await page.waitForTimeout(3000)

  expect(sent).toEqual([])
  expect(await stored(request)).toBe(10)
})

test('停留后计一次阅读 / 只抓取页面：阅读量不变', async ({ request }) => {
  seed(10)
  const response = await request.get('/posts/a/')
  expect(response.status()).toBe(200)

  expect(await stored(request)).toBe(10)
})

test('文章页显示阅读量 / 计数读取失败：正文照常，没有数字，不发计数', async ({ page }) => {
  seed(10)
  await page.route('**/api/v1/posts/a/stats', (route) => route.fulfill({ status: 500 }))
  const sent: string[] = []
  page.on('request', (r) => r.method() === 'POST' && sent.push(r.url()))
  await page.goto('/posts/a/')
  await page.waitForTimeout(6000)

  await expect(page.getByRole('heading', { level: 1, name: '示例' })).toBeVisible()
  await expect(page.getByText('一段正文。')).toBeVisible()
  await expect(page.getByRole('article').getByText(/阅读 \d/)).toHaveCount(0)
  expect(sent).toEqual([])
})

for (const scheme of ['light', 'dark'] as const) {
  test(`文章页显示阅读量 / 320px 与无障碍 — ${scheme}`, async ({ page }) => {
    seed(1234567890)
    await page.emulateMedia({ colorScheme: scheme })
    await page.setViewportSize({ width: 320, height: 800 })
    await page.goto('/posts/a/')
    await expect(page.getByText('阅读 1,234,567,890', { exact: true })).toBeVisible()

    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    ).toBe(true)
    const { violations } = await new AxeBuilder({ page }).analyze()
    expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([])
  })
}
