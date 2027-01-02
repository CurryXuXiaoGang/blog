/**
 * e2e tests for the view count on the article page (post-views). scripts/e2e.sh switches it on.
 */
import AxeBuilder from '@axe-core/playwright'
import { test, expect, type APIRequestContext, type Locator, type Page } from '@playwright/test'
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

test('文章页显示阅读量 / 关掉脚本也看得到', async ({ browser, baseURL }) => {
  seed(1234)
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false })
  try {
    const page = await context.newPage()
    await page.goto('/posts/a/')
    await expect(page.getByRole('article').getByText('阅读 1,234', { exact: true })).toBeVisible()
    await expect(page.getByText('一段正文。')).toBeVisible()
  } finally {
    await context.close()
  }
})

test('文章页显示阅读量 / 中英两种：点语言按钮立刻换', async ({ page }) => {
  seed(1234)
  await page.goto('/posts/a/')
  await page.waitForLoadState('networkidle')
  // A full reload would drop the mark, so it shows the switch happened in place.
  await page.evaluate(() => {
    ;(window as unknown as { mark: string }).mark = 'kept'
  })

  await page.getByRole('button', { name: 'English', exact: true }).click()
  await expect(page.getByRole('article').getByText('1,234 views', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: '中文', exact: true }).click()
  await expect(page.getByRole('article').getByText('阅读 1,234', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { mark?: string }).mark)).toBe('kept')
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

/** A path only the API client's code holds, to tell which files carry the client. */
const CLIENT_MARK = '/api/v1/admin/posts'

/** The scripts the page's HTML asks for, counted as post-quality.spec.ts does. */
async function firstScripts(request: APIRequestContext): Promise<string[]> {
  const html = await (await request.get('/posts/a/')).text()
  return [...html.matchAll(/<script\b[^>]*>/g)]
    .map(([tag]) => tag)
    .filter((tag) => !/\snomodule\b/i.test(tag))
    .flatMap((tag) => /\ssrc="([^"]+)"/.exec(tag)?.[1] ?? [])
}

test('停留后计一次阅读 / 停留满 5 秒：首屏不带接口客户端', async ({ page, request, baseURL }) => {
  seed(10)
  const sources = await firstScripts(request)
  expect(sources.length).toBeGreaterThan(0)
  for (const source of sources) {
    const script = await request.get(source)
    expect(script.status(), source).toBe(200)
    expect(await script.text(), source).not.toContain(CLIENT_MARK)
  }

  const sent: string[] = []
  const scripts: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'POST') sent.push(r.url())
    if (r.url().endsWith('.js')) scripts.push(r.url())
  })
  const answer = counted(page)
  await page.goto('/posts/a/')
  await page.waitForTimeout(3000)
  expect(sent).toEqual([])

  expect(await answer).toBe(204)
  await page.waitForTimeout(2000)
  expect(sent).toHaveLength(1)

  // Without a later script that does hold the mark, the check above would prove nothing.
  const first = new Set(sources.map((src) => new URL(src, baseURL).href))
  const later = await Promise.all(
    scripts.filter((url) => !first.has(url)).map(async (url) => (await request.get(url)).text()),
  )
  expect(later.some((text) => text.includes(CLIENT_MARK))).toBe(true)
})

test('停留后计一次阅读 / 停留满 5 秒 / 计数失败：客户端没下到，页面照旧', async ({
  page,
  request,
  baseURL,
}) => {
  seed(10)
  const first = new Set((await firstScripts(request)).map((src) => new URL(src, baseURL).href))
  // With likes and follows on, the scripts of those buttons hold the client too and are blocked
  // with it, so "暂时读不出来" in both places is expected here.
  const blocked: string[] = []
  await page.route('**/_next/static/**/*.js', async (route) => {
    const response = await route.fetch()
    const url = route.request().url()
    if (!first.has(url) && (await response.text()).includes(CLIENT_MARK)) {
      blocked.push(url)
      await route.abort()
    } else {
      await route.fulfill({ response })
    }
  })
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    // The browser writes this line itself for the aborted download.
    if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) {
      errors.push(message.text())
    }
  })
  const sent: string[] = []
  page.on('request', (r) => r.method() === 'POST' && sent.push(r.url()))

  await page.goto('/posts/a/')
  // The scripts of the like and the follow button are asked for first, and their retries are over
  // once both of these show.
  const unread = (place: Locator) => place.getByText('暂时读不出来')
  await expect(unread(page.getByRole('group', { name: '互动' }))).toBeVisible()
  await expect(unread(page.getByRole('region', { name: '关于作者' }))).toBeVisible()
  const buttonScripts = new Set(blocked)
  expect(buttonScripts.size).toBeGreaterThan(0)
  // A file not blocked until now is the one the count asks for at second 5.
  await expect
    .poll(() => blocked.some((url) => !buttonScripts.has(url)), { timeout: 15_000 })
    .toBe(true)
  // Time for the retry of that download, and for a POST or an error to follow.
  await page.waitForTimeout(2000)

  expect(errors).toEqual([])
  expect(sent).toEqual([])
  await expect(page.getByText('阅读 10', { exact: true })).toBeVisible()
  await expect(page.getByText('一段正文。')).toBeVisible()
})

test('停留后计一次阅读 / 只抓取页面：阅读量不变', async ({ request }) => {
  seed(10)
  const response = await request.get('/posts/a/')
  expect(response.status()).toBe(200)

  expect(await stored(request)).toBe(10)
})

test('文章页显示阅读量 / 显示阅读量：数字在初始 HTML 里，页面不再读它', async ({
  page,
  request,
}) => {
  seed(1234)
  expect(await (await request.get('/posts/a/')).text()).toContain('阅读 1,234')

  const read: string[] = []
  page.on('request', (r) => r.url().endsWith('/stats') && read.push(r.url()))
  await page.goto('/posts/a/', { waitUntil: 'networkidle' })

  await expect(page.getByRole('article').getByText('阅读 1,234', { exact: true })).toBeVisible()
  expect(read).toEqual([])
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
