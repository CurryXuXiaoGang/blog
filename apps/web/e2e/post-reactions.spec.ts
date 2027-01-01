/**
 * e2e tests for likes, favorites and /me (post-reactions). scripts/e2e.sh switches them on.
 */
import AxeBuilder from '@axe-core/playwright'
import { test, expect, type Page } from '@playwright/test'
import { refreshCount, resetFakeAuth, signIn } from './auth'
import { clearPosts, seedFavorites, seedPosts, unpublish } from './seed'

test.beforeEach(() => resetFakeAuth())
test.afterEach(() => clearPosts())

/** Posts p1 to pn. */
function seed(n = 1, title = (i: number) => `示例：第 ${i} 篇`): void {
  seedPosts(
    Array.from({ length: n }, (_, i) => ({
      slug: `p${i + 1}`,
      title: title(i + 1),
      publishedAt: new Date(Date.UTC(2026, 10, 1 + i)).toISOString(),
    })),
  )
}

const like = (page: Page) => page.getByRole('button', { name: /^点赞/ })
const favorite = (page: Page) => page.getByRole('button', { name: '收藏', exact: true })
const viewFavorites = (page: Page) => page.getByRole('link', { name: '查看我的收藏' })

/** Resolves when the page's next write has been answered. */
const written = (page: Page) =>
  page.waitForResponse((r) => ['PUT', 'DELETE'].includes(r.request().method()) && r.ok())

/** Lets the reader have favorited p1 to pn; pn is the newest. */
const favoriteAll = (n: number) =>
  seedFavorites(
    'e2e-reader',
    Array.from({ length: n }, (_, i) => `p${i + 1}`),
  )

async function expectSound(page: Page): Promise<void> {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    ),
  ).toBe(true)
  const { violations } = await new AxeBuilder({ page }).analyze()
  expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([])
}

test('点赞与取消、收藏一篇、有收藏：重新载入后仍在，/me 里看得到', async ({ page, context }) => {
  seed()
  await signIn(context, 'reader')
  await page.goto('/posts/p1/')
  await expect(like(page)).toHaveText('点赞 0')
  await expect(like(page)).toHaveAttribute('aria-pressed', 'false')

  let answer = written(page)
  await like(page).click()
  await expect(like(page)).toHaveText('点赞 1')
  await answer
  answer = written(page)
  await favorite(page).click()
  await answer
  await expect(viewFavorites(page)).toBeVisible()

  await page.reload()
  await expect(like(page)).toHaveAttribute('aria-pressed', 'true')
  await expect(like(page)).toHaveText('点赞 1')
  await expect(favorite(page)).toHaveAttribute('aria-pressed', 'true')

  answer = written(page)
  await like(page).click()
  await expect(like(page)).toHaveText('点赞 0')
  await answer

  await viewFavorites(page).click()
  await expect(page).toHaveURL('/me')
  await expect(page.getByRole('link', { name: '示例：第 1 篇' })).toHaveAttribute(
    'href',
    '/posts/p1/',
  )
})

test('别人看不到：乙的状态与列表都没有甲的收藏，公开接口没有收藏数', async ({
  page,
  context,
  browser,
}) => {
  seed()
  await signIn(context, 'reader')
  await page.goto('/posts/p1/')
  const answer = written(page)
  await favorite(page).click()
  await answer

  const theirs = await browser.newContext({ locale: 'zh-CN' })
  await signIn(theirs, 'other-reader')
  const other = await theirs.newPage()
  const own = other.waitForResponse('**/api/v1/me/posts/p1')
  await other.goto('http://localhost:3100/posts/p1/')
  expect(await (await own).json()).toEqual({ liked: false, favorited: false })
  await expect(favorite(other)).toHaveAttribute('aria-pressed', 'false')
  await other.goto('http://localhost:3100/me')
  await expect(other.getByText('还没有收藏')).toBeVisible()
  await theirs.close()

  expect(await (await page.request.get('/api/v1/posts/p1/likes')).json()).toEqual({ likes: 0 })
})

test('未登录点赞：打开时不碰个人接口，点了才提示登录，不跳转', async ({ page }) => {
  seed()
  const personal: string[] = []
  page.on('request', (r) => /\/me(\/|$)/.test(new URL(r.url()).pathname) && personal.push(r.url()))
  await page.goto('/posts/p1/?from=x')
  await expect(like(page)).toBeVisible()
  await page.waitForLoadState('networkidle')
  expect(personal).toEqual([])
  expect(await refreshCount()).toBe(0)

  await like(page).click()
  await expect(page.getByText('登录后才能点赞和收藏')).toBeVisible()
  const here = 'http://localhost:3100/posts/p1/?from=x'
  await expect(page.getByRole('article').getByRole('link', { name: '登录' })).toHaveAttribute(
    'href',
    `http://localhost:5175/login?next=${encodeURIComponent(here)}`,
  )
  await expect(like(page)).toHaveText('点赞 0')
  await expect(like(page)).toHaveAttribute('aria-pressed', 'false')
  expect(page.url()).toBe(here)
})

test('登录服务不可达：点收藏后可以重试，没有登录链接', async ({ page, context }) => {
  seed()
  await signIn(context, 'reader', { access: 'none', session: 'down' })
  await page.goto('/posts/p1/')
  await favorite(page).click()

  await expect(page.getByText('暂时无法确认身份')).toBeVisible()
  const article = page.getByRole('article')
  await expect(article.getByRole('button', { name: '重试' })).toBeVisible()
  await expect(article.getByRole('link', { name: '登录' })).toHaveCount(0)
})

test('保存失败：回到点击前，重试后保存', async ({ page, context }) => {
  seed()
  await signIn(context, 'reader')
  await page.route('**/me/posts/p1/like', (route) => route.fulfill({ status: 500 }), { times: 1 })
  await page.goto('/posts/p1/')
  await like(page).click()
  await expect(page.getByText('没有保存成功')).toBeVisible()
  await expect(like(page)).toHaveText('点赞 0')

  const answer = written(page)
  await page.getByRole('button', { name: '重试' }).click()
  await answer
  await expect(like(page)).toHaveText('点赞 1')
  await expect(page.getByText('没有保存成功')).toHaveCount(0)
})

test('默认关闭：读取 404 时没有按钮，也不多下载脚本', async ({ page }) => {
  seed()
  const scripts = async () => {
    const loaded: string[] = []
    const note = (r: { url(): string }) => /\.js(\?|$)/.test(r.url()) && loaded.push(r.url())
    page.on('request', note)
    await page.goto('/posts/p1/', { waitUntil: 'networkidle' })
    page.off('request', note)
    return new Set(loaded).size
  }
  const on = await scripts()
  await expect(like(page)).toBeVisible()

  await page.route('**/api/v1/posts/p1/likes', (route) => route.fulfill({ status: 404 }))
  const off = await scripts()
  await expect(page.getByRole('heading', { level: 1, name: '示例：第 1 篇' })).toBeVisible()
  await expect(like(page)).toHaveCount(0)
  await expect(favorite(page)).toHaveCount(0)
  expect(off).toBeLessThan(on)
})

test('有收藏与下线的文章：每页 10 篇，最新在前；取消后空了的一页回到上一页', async ({
  page,
  context,
}) => {
  seed(12)
  await signIn(context, 'reader')
  favoriteAll(12)
  unpublish('p12')
  await page.goto('/me')
  const items = page.getByRole('region', { name: '我的收藏' }).getByRole('listitem')
  await expect(items).toHaveCount(10)
  // The offline one has a section of its own.
  await expect(
    page.getByRole('region', { name: '已下线文章的点赞和收藏' }).getByRole('listitem'),
  ).toHaveCount(1)
  await expect(items.first()).toContainText('示例：第 11 篇')
  await expect(page.getByText('示例：第 12 篇')).toHaveCount(0)

  await page.getByRole('link', { name: '下一页' }).click()
  await expect(page).toHaveURL('/me?page=2')
  await expect(items).toHaveCount(1)
  await page.getByRole('button', { name: '取消收藏：示例：第 1 篇' }).click()
  await expect(items).toHaveCount(10)
  await expect(page).toHaveURL('/me')
  await expect(page.getByRole('navigation', { name: '分页' })).toHaveCount(0)
})

test('下线后在 /me 单独取消点赞和收藏', async ({ page, context }) => {
  seed()
  await signIn(context, 'reader')
  await page.goto('/posts/p1/')
  let answer = written(page)
  await like(page).click()
  await answer
  answer = written(page)
  await favorite(page).click()
  await answer
  // The feed publishes the post id beside the title, so the answer must not have it either.
  const feed = await (await page.request.get('/feed.xml')).text()
  const postId = /urn:uuid:([0-9a-f-]{36})/.exec(feed)![1]!
  unpublish('p1')

  await page.setViewportSize({ width: 320, height: 800 })
  const listed = page.waitForResponse('**/api/v1/me/offline-reactions?*')
  await page.goto('/me')
  const body = await (await listed).text()
  const section = page.getByRole('region', { name: '已下线文章的点赞和收藏' })
  const items = section.getByRole('listitem')
  await expect(items).toHaveCount(2)
  await expect(items.getByText('这篇文章已下线')).toHaveCount(2)
  await expect(page.getByText('示例：第 1 篇')).toHaveCount(0)
  await expect(section.getByRole('link')).toHaveCount(0)
  expect(body).not.toContain('示例：第 1 篇')
  expect(body).not.toContain('"p1"')
  expect(body).not.toContain(postId)
  await expectSound(page)
  for (const control of await section.getByRole('button').all()) {
    expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  }

  await section.getByRole('button', { name: '取消点赞' }).click()
  await expect(items).toHaveCount(1)
  await expect(section.getByText('已取消点赞')).toBeVisible()
  await expect(section.getByRole('heading')).toBeFocused()
  await section.getByRole('button', { name: '取消收藏' }).click()
  await expect(items).toHaveCount(0)
  await expect(section.getByText('已取消收藏')).toBeVisible()

  await page.reload()
  await expect(page.getByText('还没有收藏')).toBeVisible()
  await expect(section).toHaveCount(0)
})

test('未登录打开 /me：需要登录，没有收藏内容，不被收录', async ({ page, request }) => {
  const html = await (await request.get('/me')).text()
  expect(html).toMatch(/<meta name="robots" content="noindex"/)

  await page.goto('/me')
  await expect(page.getByText('需要登录')).toBeVisible()
  await expect(page.getByRole('main').getByRole('link', { name: '登录' })).toHaveAttribute(
    'href',
    `http://localhost:5175/login?next=${encodeURIComponent('http://localhost:3100/me')}`,
  )
  await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(0)
})

test('只用键盘：点赞、收藏、到 /me 取消收藏', async ({ page, context }) => {
  seed()
  await signIn(context, 'reader')
  await page.goto('/posts/p1/')
  await expect(like(page)).toBeVisible()
  await like(page).focus()
  let answer = written(page)
  await page.keyboard.press('Space')
  await answer
  await expect(like(page)).toHaveAttribute('aria-pressed', 'true')
  await expect(like(page)).toBeFocused()

  await page.keyboard.press('Tab')
  await expect(favorite(page)).toBeFocused()
  answer = written(page)
  await page.keyboard.press('Enter')
  await answer
  await expect(viewFavorites(page)).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(viewFavorites(page)).toBeFocused()
  await page.keyboard.press('Enter')

  const remove = page.getByRole('button', { name: '取消收藏：示例：第 1 篇' })
  await expect(remove).toBeVisible()
  await page.getByRole('link', { name: '示例：第 1 篇' }).focus()
  await page.keyboard.press('Tab')
  await expect(remove).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByText('还没有收藏')).toBeVisible()
  await expect(page.getByRole('heading', { name: '我的收藏' })).toBeFocused()
})

for (const scheme of ['light', 'dark'] as const) {
  test(`320px 与无障碍 — ${scheme}`, async ({ page, context }) => {
    seed(11, (i) => `示例 ${i}：${'ALongTitleWithoutAnySpaces'.repeat(3)}`)
    await page.emulateMedia({ colorScheme: scheme })
    await page.setViewportSize({ width: 320, height: 800 })

    // Not signed in: the notice is in the page.
    await page.goto('/posts/p1/')
    await like(page).click()
    await expect(page.getByText('登录后才能点赞和收藏')).toBeVisible()
    await expectSound(page)
    await page.goto('/me')
    await expect(page.getByText('需要登录')).toBeVisible()
    await expectSound(page)

    await signIn(context, 'reader')
    favoriteAll(11)
    await page.goto('/posts/p1/')
    await expect(viewFavorites(page)).toBeVisible()
    const answer = written(page)
    await like(page).click()
    await answer
    await expectSound(page)
    for (const control of [like(page), favorite(page), viewFavorites(page)]) {
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    }

    await page.goto('/me')
    const main = page.getByRole('main')
    await expect(main.getByRole('listitem')).toHaveCount(10)
    await expectSound(page)
    for (const control of await main.getByRole('button').or(main.getByRole('link')).all()) {
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    }
  })
}
