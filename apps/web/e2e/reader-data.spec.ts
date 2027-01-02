/**
 * e2e tests for exporting and erasing one's own data on /me (reader-data). The api lets an account
 * export 5 times an hour, for the whole run: `reader` may do so in few tests, `other-reader` uses
 * all of its times up in one.
 */
import { readFile } from 'node:fs/promises'
import AxeBuilder from '@axe-core/playwright'
import { test, expect, type Page } from '@playwright/test'
import { resetFakeAuth, signIn } from './auth'
import { addresses, expectWithout, postIds, REACTIONS, SITE, written } from './reactions'
import { clearPosts, seedFavorites, seedPosts, unpublish } from './seed'

test.beforeEach(() => resetFakeAuth())
test.afterEach(() => clearPosts())

function seed(...slugs: string[]): void {
  seedPosts(
    slugs.map((slug) => ({
      slug,
      title: `示例：${slug}`,
      publishedAt: '2026-11-01T00:00:00Z',
    })),
  )
}

const button = (page: Page, name: string) =>
  page.getByRole('main').getByRole('button', { name, exact: true })

/** Likes the post and makes it a favorite, as the reader does. */
async function react(page: Page, slug: string): Promise<void> {
  await page.goto(`/posts/${slug}/`)
  for (const name of [/^点赞/, /^收藏$/]) {
    const answer = written(page)
    await page.getByRole('button', { name }).click()
    await answer
  }
}

const likes = async (page: Page, slug: string) =>
  ((await (await page.request.get(`/api/v1/posts/${slug}/likes`)).json()) as { likes: number })
    .likes

/** Whatever the page asks an api to change from now on: favorites are removed by POST. */
function erasures(page: Page): string[] {
  const sent: string[] = []
  page.on('request', (r) => {
    const { pathname } = new URL(r.url())
    if (pathname.startsWith('/api/') && !['GET', 'HEAD'].includes(r.method())) {
      sent.push(`${r.method()} ${pathname}`)
    }
  })
  return sent
}

test('导出：下载的文件含本人的记录，下线的文章没有标题与地址', async ({ page, context }) => {
  seed('p1', 'gone')
  await signIn(context, 'reader')
  await react(page, 'p1')
  await react(page, 'gone')
  unpublish('gone')
  await page.goto('/me')

  const downloading = page.waitForEvent('download')
  await button(page, '导出我的数据').click()
  const download = await downloading
  expect(download.suggestedFilename()).toBe('blog-data.json')
  await expect(page.getByText('已导出，文件名是 blog-data.json')).toBeVisible()

  const text = await readFile(await download.path(), 'utf8')
  const time = expect.stringMatching(/^\d{4}-\d\d-\d\dT.*Z$/)
  expect(JSON.parse(text)).toEqual({
    nickname: '读者甲',
    likes: [
      { slug: null, title: null, likedAt: time },
      { slug: 'p1', title: '示例：p1', likedAt: time },
    ],
    favorites: [
      { slug: null, title: null, favoritedAt: time },
      { slug: 'p1', title: '示例：p1', favoritedAt: time },
    ],
    follows: [],
    comments: [],
    reports: [],
    blocked: false,
  })
  expect(text).not.toContain('gone')
})

test('超过次数：第 6 次说明多久后可再导出', async ({ page, context }) => {
  await signIn(context, 'other-reader')
  // Some may be used up already when the test is retried.
  for (let i = 0; i < 5; i++) await page.request.get('/api/v1/me/export')
  await page.goto('/me')
  await button(page, '导出我的数据').click()

  await expect(page.getByText(/^每小时最多导出 5 次，请在 \d+ 分钟后再试$/)).toBeVisible()
  await expect(button(page, '导出我的数据')).toHaveAttribute('aria-disabled', 'true')
})

test('取消：没有任何数据被删除', async ({ page, context }) => {
  seed('p1')
  await signIn(context, 'reader')
  await react(page, 'p1')
  await page.goto('/me')
  const sent = erasures(page)
  await button(page, '删除我的数据').click()
  await button(page, '取消').click()
  await expect(button(page, '确认删除')).toHaveCount(0)

  await page.reload()
  await expect(page.getByRole('link', { name: '示例：p1' })).toBeVisible()
  expect(sent).toEqual([])
  expect(await likes(page, 'p1')).toBe(1)
})

test('确认删除：点赞数减 1，收藏列表为空', async ({ page, context }) => {
  seed('p1')
  await signIn(context, 'reader')
  await react(page, 'p1')
  expect(await likes(page, 'p1')).toBe(1)
  await page.goto('/me')
  await expect(page.getByRole('link', { name: '示例：p1' })).toBeVisible()
  await button(page, '删除我的数据').click()
  await button(page, '确认删除').click()

  await expect(page.getByText('已删除你的点赞、收藏、关注和昵称')).toBeVisible()
  await expect(page.getByText('还没有收藏')).toBeVisible()
  await expect(page.getByRole('link', { name: '示例：p1' })).toHaveCount(0)
  expect(await likes(page, 'p1')).toBe(0)

  await page.goto('/posts/p1/')
  await expect(page.getByRole('button', { name: /^点赞/ })).toHaveAccessibleName('点赞 0')
  await expect(page.getByRole('button', { name: /^点赞/ })).toHaveAttribute('aria-pressed', 'false')
})

test('点赞收藏的请求网址不含文章 / 我的页列表里取消', async ({ page, context }) => {
  // Unlike any other word, so that finding it in an address means one of the posts.
  const word = 'quokka-lighthouse'
  const slugs = Array.from({ length: 11 }, (_, i) => `${word}-${i + 1}`)
  // An account of its own, so as not to use up an export of `reader`.
  const account = 'walrus-reader-list'
  seed(...slugs)
  seedFavorites(account, slugs)
  const ids = await postIds(page, 11)
  await signIn(context, 'reader', { account })

  // From before the page is opened: nothing on the way here names a post either.
  const asked = addresses(page)
  await page.goto('/me')
  const items = page.getByRole('region', { name: '我的收藏' }).getByRole('listitem')
  await expect(items).toHaveCount(10)
  await page.getByRole('link', { name: '下一页' }).click()
  await expect(page).toHaveURL('/me?page=2')
  await expect(items).toHaveCount(1)
  const answer = written(page)
  // The oldest favorite is on the last page.
  await button(page, `取消收藏：示例：${word}-1`).click()
  await answer
  await expect(page.getByText(`已取消收藏：示例：${word}-1`, { exact: true })).toBeVisible()
  await expect(items).toHaveCount(10)

  const downloading = page.waitForEvent('download')
  await button(page, '导出我的数据').click()
  await downloading
  await expect(page.getByText('已导出，文件名是 blog-data.json')).toBeVisible()
  await button(page, '删除我的数据').click()
  await button(page, '确认删除').click()
  await expect(page.getByText('已删除你的点赞、收藏、关注和昵称')).toBeVisible()
  await expect(page.getByText('还没有收藏')).toBeVisible()

  expect(asked).toEqual(
    expect.arrayContaining([
      `${SITE}/me?page=2`,
      `${SITE}/api/v1/me/favorites?page=2&page_size=10`,
      `${SITE}${REACTIONS}`,
      `${SITE}/api/v1/me/export`,
      `${SITE}/api/v1/me/data`,
    ]),
  )
  expectWithout(asked, [word, ...ids, account])
})

test('删除失败：提示与重试，数据仍在', async ({ page, context }) => {
  seed('p1')
  await signIn(context, 'reader')
  await react(page, 'p1')
  await page.route('**/api/v1/me/data', (route) => route.fulfill({ status: 500 }), { times: 1 })
  await page.goto('/me')
  await button(page, '删除我的数据').click()
  await button(page, '确认删除').click()
  await expect(page.getByText('没有删除成功')).toBeVisible()
  await expect(page.getByRole('link', { name: '示例：p1' })).toBeVisible()
  expect(await likes(page, 'p1')).toBe(1)

  await button(page, '重试').click()
  await expect(page.getByText('还没有收藏')).toBeVisible()
  expect(await likes(page, 'p1')).toBe(0)
})

test('点赞收藏关闭时：仍可删除；未登录只有一个「需要登录」', async ({ page, context }) => {
  await page.route('**/api/v1/me/favorites?*', (route) => route.fulfill({ status: 404 }))
  await page.goto('/me')
  await expect(page.getByText('需要登录')).toHaveCount(1)
  await expect(page.getByRole('main').getByRole('button')).toHaveCount(0)

  await signIn(context, 'reader')
  await page.goto('/me')
  await button(page, '删除我的数据').click()
  await button(page, '确认删除').click()
  await expect(page.getByText('已删除你的点赞、收藏、关注和昵称')).toBeVisible()
  await expect(page.getByRole('heading', { name: '我的收藏' })).toHaveCount(0)
})

test('/me 不许被别的页面嵌入', async ({ request }) => {
  for (const path of ['/me', '/me?page=1']) {
    const { 'content-security-policy': policy } = (await request.get(path)).headers()
    expect(policy).toBe("frame-ancestors 'none'")
  }
})

test('只用键盘：展开、取消、再展开并确认删除', async ({ page, context }) => {
  await signIn(context, 'reader')
  await page.goto('/me')
  await button(page, '导出我的数据').focus()
  await page.keyboard.press('Tab')
  await expect(button(page, '删除我的数据')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('group', { name: '删除你在博客的数据？' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(button(page, '确认删除')).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(button(page, '取消')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(button(page, '删除我的数据')).toBeFocused()

  await page.keyboard.press('Space')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await expect(page.getByText('已删除你的点赞、收藏、关注和昵称')).toBeVisible()
  await expect(page.getByRole('heading', { name: '我的数据' })).toBeFocused()
})

for (const scheme of ['light', 'dark'] as const) {
  test(`320px 与无障碍 — ${scheme}`, async ({ page, context }) => {
    await page.emulateMedia({ colorScheme: scheme })
    await page.setViewportSize({ width: 320, height: 800 })
    await page.route('**/api/v1/me/data', (route) => route.fulfill({ status: 500 }))
    await page.route('**/api/v1/me/export', (route) =>
      route.fulfill({ status: 429, headers: { 'Retry-After': '2400' } }),
    )
    await signIn(context, 'reader')
    await page.goto('/me')
    await button(page, '导出我的数据').click()
    await expect(page.getByText(/请在 40 分钟后再试/)).toBeVisible()
    await button(page, '删除我的数据').click()
    await button(page, '确认删除').click()
    await expect(page.getByText('没有删除成功')).toBeVisible()

    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    ).toBe(true)
    const { violations } = await new AxeBuilder({ page }).analyze()
    expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([])
    for (const control of await page.getByRole('main').getByRole('button').all()) {
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    }
  })
}
