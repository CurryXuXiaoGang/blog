/**
 * e2e tests for likes, favorites and /me (post-reactions). scripts/e2e.sh switches them on.
 */
import AxeBuilder from '@axe-core/playwright'
import { test, expect, type Locator, type Page } from '@playwright/test'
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
import { clearPosts, seedFavorites, seedLikes, seedPosts, unpublish } from './seed'
import { boxOf, expectNoOverlap, expectTapTarget } from './tap'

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
  // The author card loses its script as well, and has a notice of its own.
  const rail = page.getByRole('group', { name: '互动' })

  await expect(rail.getByText('暂时读不出来')).toBeVisible()
  await expect(like(page)).toHaveAccessibleName('点赞 0')
  await expect(like(page).getByText('0', { exact: true })).toBeVisible()
  await expect(like(page)).toHaveAttribute('aria-disabled', 'true')
  await expect(page.getByRole('heading', { level: 1, name: '示例：第 1 篇' })).toBeVisible()

  await page.unroute(later)
  await rail.getByRole('button', { name: '重试' }).click()
  await expect(like(page)).toHaveAttribute('aria-disabled', 'false')
  await expect(rail.getByText('暂时读不出来')).toHaveCount(0)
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

// ─── 文章页互动栏 ──────────────────────────────────────────────────────────────

const group = (page: Page) => page.getByRole('group', { name: /^(互动|Actions)$/ })
const railButtons = (page: Page) => group(page).locator('[data-action]')
/** The open notice of the rail. */
const tip = (page: Page) => group(page).locator('[role="status"] > div:visible')

/** Four posts with one tag, so that an article has related ones; p1 has a long body. */
function seedRelated(): void {
  const body = [
    '## 第一节',
    '[甲链接](https://example.com/a)',
    ...Array.from({ length: 20 }, (_, i) => `填充段落 ${i + 1}。`),
    '## 第二节',
    '```bash\necho one\n```',
    '[乙链接](https://example.com/b)',
    '## 第三节',
    '正文结束。',
  ].join('\n\n')
  seedPosts(
    Array.from({ length: 4 }, (_, i) => ({
      slug: `p${i + 1}`,
      title: `示例：第 ${i + 1} 篇`,
      body,
      tags: ['示例标签'],
      publishedAt: new Date(Date.UTC(2026, 10, 1 + i)).toISOString(),
    })),
  )
}

/** What must stay where it is: the rail and its buttons, the title, the body, the related posts. */
async function places(page: Page) {
  const parts = [
    group(page),
    page.locator('h1'),
    page.locator('[data-post-body]'),
    page.getByRole('region', { name: /^(相关文章|Related posts)$/ }),
    ...(await railButtons(page).all()),
  ]
  return Promise.all(parts.map(boxOf))
}

async function expectInViewport(page: Page, locator: Locator): Promise<void> {
  const { x, y, width, height } = await boxOf(locator)
  const viewport = page.viewportSize()!
  expect(x).toBeGreaterThanOrEqual(0)
  expect(y).toBeGreaterThanOrEqual(0)
  expect(x + width).toBeLessThanOrEqual(viewport.width)
  expect(y + height).toBeLessThanOrEqual(viewport.height)
}

async function expectApart(first: Locator, second: Locator): Promise<void> {
  const [a, b] = await Promise.all([boxOf(first), boxOf(second)])
  const overlaps =
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
  expect(overlaps, JSON.stringify([a, b])).toBe(false)
}

for (const width of [320, 390, 1024, 1280]) {
  test(`文章页互动栏 / 打开时不跳 — ${width}px`, async ({ page, context }) => {
    // Several responses are held back for 3 seconds each.
    test.setTimeout(60_000)
    seedRelated()
    await signIn(context, 'reader', own(`nojump-${width}`))
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/posts/p1/')
    const saved = written(page)
    await like(page).click()
    await saved

    for (const late of ['**/*.js', '**/api/auth/**', '**/api/v1/me/**']) {
      await page.route(late, async (route) => {
        await new Promise((done) => setTimeout(done, 3000))
        await route.continue()
      })
    }
    await page.goto('/posts/p1/', { waitUntil: 'commit' })
    await expect(page.getByRole('contentinfo')).toBeAttached()
    await expect(page.getByRole('region', { name: '相关文章' })).toBeAttached()
    await expect(like(page)).not.toHaveAttribute('aria-pressed')
    // The style sheets are not held back.
    await expect(group(page)).toHaveCSS('display', 'flex')
    const before = await places(page)

    await expect(like(page)).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 })
    await expect(like(page)).toHaveAttribute('aria-disabled', 'false')
    expect(await places(page)).toEqual(before)
  })
}

for (const width of [390, 1280]) {
  test(`文章页互动栏 / 提示不推动内容 — ${width}px`, async ({ page }) => {
    seedRelated()
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/posts/p1/')
    await expect(like(page)).toHaveAttribute('aria-disabled', 'false')
    const before = await places(page)

    for (const close of ['Escape', 'button'] as const) {
      await like(page).click()
      await expect(page.getByText('登录后才能点赞和收藏')).toBeVisible()
      await expect(tip(page).getByRole('link', { name: '登录' })).toBeVisible()
      await expectInViewport(page, tip(page))
      await expectApart(tip(page), group(page))
      expect(await places(page)).toEqual(before)
      if (close === 'Escape') await page.keyboard.press('Escape')
      else await tip(page).getByRole('button', { name: '关闭' }).click()
      await expect(page.getByText('登录后才能点赞和收藏')).toBeHidden()
      await expect(like(page)).toBeFocused()
    }
  })
}

for (const width of [1280, 1024]) {
  for (const [likes, shown] of [
    [46, '46'],
    [12345, '12k'],
  ] as const) {
    test(`文章页互动栏 / 提示不压住点赞数 — ${width}px，${likes} 个赞`, async ({ page }) => {
      seed()
      seedLikes('p1', likes)
      await page.setViewportSize({ width, height: 800 })
      await page.goto('/posts/p1/')
      await expect(like(page)).toHaveAttribute('aria-disabled', 'false')

      await like(page).click()
      await expect(page.getByText('登录后才能点赞和收藏')).toBeVisible()
      await expectApart(tip(page), like(page).getByText(shown, { exact: true }))
      await expectInViewport(page, tip(page))
    })
  }
}

for (const width of [1024, 1280]) {
  for (const size of [16, 32]) {
    test(`文章页互动栏 / 圆标不压卡片和图标 — ${width}px，根字号 ${size}px`, async ({ page }) => {
      seed()
      seedLikes('p1', 46)
      await page.setViewportSize({ width, height: 800 })
      await page.goto('/posts/p1/')
      await expect(like(page)).toHaveAttribute('aria-disabled', 'false')
      await page.addStyleTag({ content: `html { font-size: ${size}px }` })

      const count = like(page).locator('span[title]:not(:empty)')
      const card = page.locator('[data-post-body]').locator('..')
      // Written into the number itself: 999k likes are too many rows to seed.
      for (const shown of ['46', '999', '1.2k', '12k', '999k']) {
        await count.evaluate((el, text) => (el.textContent = text), shown)
        await expectApart(count, card)
        await expectApart(count, like(page).locator('svg'))
        await expectInViewport(page, count)
      }
    })
  }
}

for (const [language, words] of Object.entries(WORDS)) {
  test.describe(`底栏 ${language}`, () => {
    test.use({ locale: words.locale })

    for (const [size, height] of [16, 32].flatMap((s) => [480, 640, 720].map((h) => [s, h]))) {
      test(`文章页互动栏 / 底栏不挡东西 — ${language} 根字号 ${size}px 320×${height}`, async ({
        page,
      }) => {
        seedRelated()
        await page.setViewportSize({ width: 320, height: height! })
        await page.goto('/posts/p1/', { waitUntil: 'networkidle' })
        await page.addStyleTag({ content: `html { font-size: ${size}px }` })
        const bar = await boxOf(group(page))
        expect(Math.abs(bar.y + bar.height - height!)).toBeLessThanOrEqual(1)

        let stops = 0
        for (; stops < 100; stops += 1) {
          await page.keyboard.press('Tab')
          const covered = await page.evaluate(() => {
            const focused = document.activeElement
            if (!focused || focused === document.body) return null
            const bar = document.querySelector('[role="group"]')!
            // Nothing has to scroll to show a button of the bar.
            if (bar.contains(focused)) return scrollY === 0 ? false : `scrolled to ${scrollY}`
            const own = focused.getBoundingClientRect()
            const over = bar.getBoundingClientRect()
            const hidden = own.top >= over.top && own.bottom <= over.bottom
            return hidden || own.bottom <= 0 || own.top >= innerHeight
              ? focused.outerHTML.slice(0, 100)
              : false
          })
          if (covered === null) break
          expect(covered).toBe(false)
        }
        // The walk reached the footer and left the page.
        expect(stops).toBeGreaterThan(8)
        expect(stops).toBeLessThan(100)

        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
        const footer = page.getByRole('contentinfo')
        for (const link of await footer.getByRole('link').all()) {
          expect(
            await link.evaluate((el) => {
              const { x, y, width, height } = el.getBoundingClientRect()
              return document.elementFromPoint(x + width / 2, y + height / 2) === el
            }),
          ).toBe(true)
        }
        const end = await boxOf(group(page))
        expect(end.y + end.height).toBeLessThanOrEqual((await boxOf(footer)).y)
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
          ),
        ).toBe(true)
      })
    }
  })
}

const NOTICE = {
  zh: { signIn: '登录', close: '关闭', said: '登录后才能点赞和收藏' },
  en: { signIn: 'Sign in', close: 'Close', said: 'Sign in to like and favorite posts' },
}

for (const language of ['zh', 'en'] as const) {
  const words = WORDS[language]
  const notice = NOTICE[language]
  const title = language === 'zh' ? '中文界面' : '英文界面'

  test.describe(title, () => {
    test.use({ locale: words.locale })

    for (const width of [320, 1280]) {
      test(`文章页互动栏 / ${title} — ${width}px`, async ({ page }) => {
        seed()
        seedLikes('p1', 46)
        await page.setViewportSize({ width, height: 800 })
        await page.goto('/posts/p1/')
        const rail = page.getByRole('group', { name: words.group, exact: true })
        await expect(railButtons(page)).toHaveCount(3)
        const [likes, favorites, sharing] = await railButtons(page).all()
        await expect(likes!).toHaveAttribute('aria-disabled', 'false')
        await expect(likes!).toHaveAccessibleName(`${words.like} 46`)
        await expect(favorites!).toHaveAccessibleName(words.favorite)
        await expect(sharing!).toHaveAccessibleName(language === 'zh' ? '分享' : 'Share')

        const button = await boxOf(likes!)
        const count = await boxOf(likes!.getByText('46', { exact: true }))
        const icon = await boxOf(likes!.locator('svg'))
        if (width >= 1024) {
          // On the top right corner of the button.
          expect(count.x).toBeGreaterThan(button.x + button.width / 2)
          expect(count.y).toBeLessThan(button.y)
          expect(count.x + count.width).toBeGreaterThanOrEqual(button.x + button.width)
        } else {
          expect(count.x).toBeGreaterThanOrEqual(icon.x + icon.width)
          expect(count.y).toBeGreaterThanOrEqual(button.y)
          expect(count.y + count.height).toBeLessThanOrEqual(button.y + button.height)
        }

        await likes!.click()
        await expect(page.getByText(notice.said)).toBeVisible()
        await expect(tip(page).getByRole('link', { name: notice.signIn })).toBeVisible()
        await expect(tip(page).getByRole('button', { name: notice.close })).toBeVisible()
        await expectInViewport(page, tip(page))
        await expectApart(tip(page), rail)
        expect(await tip(page).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
        if (language === 'en') {
          expect(await rail.evaluate((el) => el.outerHTML)).not.toMatch(/[\u4e00-\u9fff]/)
        }
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
          ),
        ).toBe(true)
      })
    }
  })
}

for (const scheme of ['light', 'dark'] as const) {
  for (const width of [320, 1280]) {
    test(`文章页互动栏 / 名字、状态与点击范围 — ${width}px ${scheme}`, async ({
      page,
      context,
    }) => {
      seed()
      seedLikes('p1', 45)
      await page.emulateMedia({ colorScheme: scheme })
      await page.setViewportSize({ width, height: 800 })
      await signIn(context, 'reader', own(`names-${width}-${scheme}`))
      await page.goto('/posts/p1/')
      await expect(like(page)).toHaveAttribute('aria-pressed', 'false')
      const saved = written(page)
      await like(page).click()
      await saved

      await expect(railButtons(page)).toHaveCount(3)
      const buttons = await railButtons(page).all()
      for (const [index, name] of ['点赞 46', '收藏', '分享'].entries()) {
        await expect(buttons[index]!).toHaveAccessibleName(name)
      }
      await expect(like(page)).toHaveAttribute('aria-pressed', 'true')
      for (const button of buttons) await expectTapTarget(page, button)
      for (const [index, button] of buttons.entries()) {
        for (const other of buttons.slice(index + 1)) await expectNoOverlap(button, other)
      }
      await expectSound(page)
    })
  }
}

for (const language of ['zh', 'en'] as const) {
  const words = WORDS[language]

  test.describe(`上千的点赞数 ${language}`, () => {
    test.use({ locale: words.locale })

    for (const width of [390, 1280]) {
      test(`文章页互动栏 / 名字、状态与点击范围 — 1204 个赞，${language} ${width}px`, async ({
        page,
        context,
      }) => {
        seed()
        seedLikes('p1', 1204)
        await page.setViewportSize({ width, height: 800 })
        await page.goto('/posts/p1/')
        await expect(railButtons(page).first()).toHaveAttribute('aria-disabled', 'false')
        const names = [`${words.like} 1,204`, words.favorite, language === 'zh' ? '分享' : 'Share']
        for (const [index, name] of names.entries()) {
          await expect(railButtons(page).nth(index)).toHaveAccessibleName(name)
        }
        await expect(railButtons(page).first().getByText('1.2k', { exact: true })).toBeVisible()

        await expectSound(page)

        // The full number still shows on hover, over the button and over its number.
        for (const target of [
          railButtons(page).first(),
          railButtons(page).first().getByText('1.2k', { exact: true }),
        ]) {
          const over = await target.evaluate((el) => {
            const { x, y, width, height } = el.getBoundingClientRect()
            const hit = document.elementFromPoint(x + width / 2, y + height / 2)
            return hit?.closest('[title]')?.getAttribute('title')
          })
          expect(over).toBe(names[0])
        }

        // What Chromium hands a screen reader: a description would be read after the name.
        const reader = await context.newCDPSession(page)
        const { nodes } = await reader.send('Accessibility.getFullAXTree')
        for (const name of names) {
          const button = nodes.find((n) => n.role?.value === 'button' && n.name?.value === name)
          expect(button, name).toBeDefined()
          expect(button!.description?.value ?? '', name).not.toBe(name)
        }
      })
    }
  })
}
