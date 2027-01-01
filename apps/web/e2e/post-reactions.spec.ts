/**
 * e2e tests for likes, favorites and /me (post-reactions). scripts/e2e.sh switches them on.
 */
import AxeBuilder from '@axe-core/playwright'
import { test, expect, type Page } from '@playwright/test'
import { refreshCount, resetFakeAuth, signIn } from './auth'
import {
  addresses,
  expectWithout,
  OFFLINE_CANCEL,
  postIds,
  REACTIONS,
  SITE,
  written,
} from './reactions'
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

/**
 * An account of its own, for a test that saves more than once: the limit of 30 writes a minute
 * counts per account, across the tests.
 */
const own = (name: string) => ({ account: `walrus-reader-${name}` })

/** Takes the favorite back and makes it again, which brings the link to /me. */
async function refavorite(page: Page): Promise<void> {
  for (const pressed of ['false', 'true']) {
    const answer = written(page)
    await favorite(page).click()
    await answer
    await expect(favorite(page)).toHaveAttribute('aria-pressed', pressed)
  }
}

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
  await signIn(context, 'reader', own('reload'))
  await page.goto('/posts/p1/')
  await expect(like(page)).toHaveAccessibleName('点赞 0')
  await expect(like(page)).toHaveAttribute('aria-pressed', 'false')

  let answer = written(page)
  await like(page).click()
  await expect(like(page)).toHaveAccessibleName('点赞 1')
  await answer
  answer = written(page)
  await favorite(page).click()
  await answer
  await expect(viewFavorites(page)).toBeVisible()

  await page.reload()
  await expect(like(page)).toHaveAttribute('aria-pressed', 'true')
  await expect(like(page)).toHaveAccessibleName('点赞 1')
  await expect(favorite(page)).toHaveAttribute('aria-pressed', 'true')
  // The link only follows a click that has just made it a favorite.
  await expect(viewFavorites(page)).toHaveCount(0)
  await refavorite(page)

  answer = written(page)
  await like(page).click()
  await expect(like(page)).toHaveAccessibleName('点赞 0')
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
  await expect(like(page)).toHaveAccessibleName('点赞 0')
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
  await page.route(`**${REACTIONS}`, (route) => route.fulfill({ status: 500 }), { times: 1 })
  await page.goto('/posts/p1/')
  await like(page).click()
  await expect(page.getByText('没有保存成功')).toBeVisible()
  await expect(like(page)).toHaveAccessibleName('点赞 0')

  const answer = written(page)
  await page.getByRole('button', { name: '重试' }).click()
  await answer
  await expect(like(page)).toHaveAccessibleName('点赞 1')
  await expect(page.getByText('没有保存成功')).toHaveCount(0)
})

test('按钮的脚本没下来：点赞数仍在，恢复后点「重试」可以点赞', async ({ page, context }) => {
  seed()
  await signIn(context, 'reader', own('chunk'))
  // What the page's HTML names is let through; everything asked for later is not.
  const html = await (await page.request.get('/posts/p1/')).text()
  const named = new Set([...html.matchAll(/<script\b[^>]*\ssrc="([^"]+)"/g)].map(([, src]) => src))
  const later = (url: URL) => url.pathname.endsWith('.js') && !named.has(url.pathname)
  await page.route(later, (route) => route.abort())
  await page.goto('/posts/p1/')

  await expect(page.getByText('暂时读不出来')).toBeVisible()
  await expect(like(page)).toHaveAccessibleName('点赞 0')
  await expect(like(page)).toHaveText('0')
  await expect(like(page)).toHaveAttribute('aria-disabled', 'true')
  await expect(page.getByRole('heading', { level: 1, name: '示例：第 1 篇' })).toBeVisible()

  await page.unroute(later)
  await page.getByRole('button', { name: '重试' }).click()
  await expect(like(page)).toHaveAttribute('aria-disabled', 'false')
  await expect(page.getByText('暂时读不出来')).toHaveCount(0)
  const answer = written(page)
  await like(page).click()
  await answer
  await expect(like(page)).toHaveAccessibleName('点赞 1')
})

test('登录后回到这篇文章看到自己的状态，退出后重新打开没有按下的按钮', async ({
  page,
  context,
}) => {
  seed()
  await page.goto('/posts/p1/?from=x')
  await like(page).click()
  const link = page.getByRole('article').getByRole('link', { name: '登录' })
  const next = new URL((await link.getAttribute('href'))!).searchParams.get('next')!
  expect(next).toBe('http://localhost:3100/posts/p1/?from=x')

  // The fake login service has no page to sign in on: the cookies it would leave, and back.
  await signIn(context, 'reader', own('return'))
  seedFavorites(own('return').account, ['p1'])
  await page.goto(next)
  await expect(favorite(page)).toHaveAttribute('aria-pressed', 'true')
  await expect(like(page)).toHaveAttribute('aria-pressed', 'false')
  const answer = written(page)
  await like(page).click()
  await answer
  await page.reload()
  await expect(like(page)).toHaveAttribute('aria-pressed', 'true')
  await expect(favorite(page)).toHaveAttribute('aria-pressed', 'true')

  await context.clearCookies()
  await page.goto(next, { waitUntil: 'networkidle' })
  await expect(like(page)).toHaveAttribute('aria-disabled', 'false')
  await expect(like(page)).toHaveAccessibleName('点赞 1')
  await expect(like(page)).toHaveAttribute('aria-pressed', 'false')
  await expect(favorite(page)).toHaveAttribute('aria-pressed', 'false')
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

const share = (page: Page) => page.getByRole('button', { name: '分享', exact: true })

test('分享文章 / 电脑上复制：剪贴板是规范地址，版面不动', async ({ page, context }) => {
  seed()
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/posts/p1/?from=x')
  await expect(share(page)).toHaveAttribute('aria-disabled', 'false')
  const title = page.getByRole('heading', { level: 1 })
  const before = await title.boundingBox()

  await share(page).click()
  await expect(page.getByRole('status').filter({ hasText: '链接已复制' })).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${SITE}/posts/p1/`)
  expect(await title.boundingBox()).toEqual(before)
})

test('分享文章 / 复制不了：320px 下给出可选中的地址', async ({ page }) => {
  seed()
  await page.addInitScript(() => {
    navigator.clipboard.writeText = () => Promise.reject(new DOMException('', 'NotAllowedError'))
  })
  await page.setViewportSize({ width: 320, height: 800 })
  await page.goto('/posts/p1/')
  await share(page).click()

  await expect(page.getByText('复制失败')).toBeVisible()
  const address = page.getByRole('status').getByText(`${SITE}/posts/p1/`, { exact: true })
  await expect(address).toBeVisible()
  await expect(address).toHaveCSS('user-select', 'all')
  await expectSound(page)
})

const WORDS = {
  zh: {
    locale: 'zh-CN',
    lang: 'zh-CN',
    group: '互动',
    like: '点赞',
    favorite: '收藏',
    viewFavorites: '查看我的收藏',
    me: '我的',
    favorites: '我的收藏',
    noFavorites: '还没有收藏',
    offline: '已下线文章的点赞和收藏',
    offlinePost: '这篇文章已下线',
    likedOn: /^点赞于 \d{4}-\d\d-\d\d$/,
    favoritedOn: /^收藏于 \d{4}-\d\d-\d\d$/,
    unlike: '取消点赞',
    unfavorite: '取消收藏',
    unliked: '已取消点赞',
    unfavorited: '已取消收藏',
  },
  en: {
    locale: 'en-US',
    lang: 'en',
    group: 'Actions',
    like: 'Like',
    favorite: 'Favorite',
    viewFavorites: 'View my favorites',
    me: 'My page',
    favorites: 'My favorites',
    noFavorites: 'No favorites yet',
    offline: 'Likes and favorites on posts taken offline',
    offlinePost: 'This post has been taken offline',
    likedOn: /^Liked on \d{4}-\d\d-\d\d$/,
    favoritedOn: /^Added on \d{4}-\d\d-\d\d$/,
    unlike: 'Unlike',
    unfavorite: 'Remove',
    unliked: 'Like removed',
    unfavorited: 'Removed from favorites',
  },
}

for (const [language, words] of Object.entries(WORDS)) {
  test.describe(`界面语言 ${language}`, () => {
    test.use({ locale: words.locale })

    test('点赞收藏的请求网址不含文章 / 走一遍', async ({ page, context }) => {
      // Unlike any other word, so that finding it in an address means the post.
      const slug = `quokka-lighthouse-${language}`
      // An account of its own: the limit on writes counts per account, across the tests.
      const account = `walrus-reader-${language}`
      seedPosts([{ slug, title: '示例', publishedAt: '2026-11-01T00:00:00Z' }])
      const ids = await postIds(page, 1)
      await signIn(context, 'reader', { account })

      // Opening an article reads it by its address, and counts the view 5 seconds later. Both are
      // over before the first click, so nothing has to be left out of what is recorded after it.
      const own = page.waitForResponse(`**/api/v1/me/posts/${slug}`)
      const counted = page.waitForResponse(`**/api/v1/posts/${slug}/views`)
      await page.goto(`/posts/${slug}/`)
      await Promise.all([own, counted])
      await page.waitForLoadState('networkidle')
      await expect(page.locator('html')).toHaveAttribute('lang', words.lang)

      const group = page.getByRole('group', { name: words.group, exact: true })
      // Without sharing and the notice's close button.
      const buttons = group.locator('[data-action="like"], [data-action="favorite"]')
      const link = group.getByRole('link')
      const shows = async (likes: 0 | 1, favorited: boolean) => {
        await expect(buttons).toHaveCount(2)
        await expect(buttons.first()).toHaveAccessibleName(`${words.like} ${likes}`)
        await expect(buttons.last()).toHaveAccessibleName(words.favorite)
        await expect(buttons.first()).toHaveAttribute('aria-pressed', String(likes === 1))
        await expect(buttons.last()).toHaveAttribute('aria-pressed', String(favorited))
        await expect(link).toHaveCount(favorited ? 1 : 0)
        if (favorited) await expect(link).toHaveText(words.viewFavorites)
      }
      const press = async (name: string) => {
        const answer = written(page)
        await group.getByRole('button', { name, exact: true }).click()
        await answer
      }
      await shows(0, false)

      const asked = addresses(page)
      await press(`${words.like} 0`)
      await shows(1, false)
      await press(`${words.like} 1`)
      await shows(0, false)
      await press(words.favorite)
      await shows(0, true)
      await press(words.favorite)
      await shows(0, false)
      await press(`${words.like} 0`)
      await shows(1, false)
      await press(words.favorite)
      await shows(1, true)

      unpublish(slug)
      await link.click()
      await expect(page).toHaveURL('/me')
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(words.me)
      await expect(
        page
          .getByRole('region', { name: words.favorites, exact: true })
          .getByText(words.noFavorites, { exact: true }),
      ).toBeVisible()
      const section = page.getByRole('region', { name: words.offline, exact: true })
      const items = section.getByRole('listitem')
      await expect(items).toHaveCount(2)
      await expect(items.getByText(words.offlinePost, { exact: true })).toHaveCount(2)
      await expect(items.getByText(words.likedOn)).toHaveCount(1)
      await expect(items.getByText(words.favoritedOn)).toHaveCount(1)

      for (const [name, said, left] of [
        [words.unlike, words.unliked, 1],
        [words.unfavorite, words.unfavorited, 0],
      ] as const) {
        const answer = written(page)
        await section.getByRole('button', { name, exact: true }).click()
        await answer
        await expect(section.getByText(said, { exact: true })).toBeVisible()
        await expect(items).toHaveCount(left)
      }

      expect(asked.filter((address) => address === `${SITE}${REACTIONS}`)).toHaveLength(6)
      expect(asked.filter((address) => address === `${SITE}${OFFLINE_CANCEL}`)).toHaveLength(2)
      expectWithout(asked, [slug, ...ids, account])
    })
  })
}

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
  // Drawn with the page, and unusable until its script is here.
  await expect(like(page)).toHaveAttribute('aria-disabled', 'false')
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

    await signIn(context, 'reader', own(scheme))
    seedFavorites(
      own(scheme).account,
      Array.from({ length: 11 }, (_, i) => `p${i + 1}`),
    )
    await page.goto('/posts/p1/')
    await expect(favorite(page)).toHaveAttribute('aria-pressed', 'true')
    await refavorite(page)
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
