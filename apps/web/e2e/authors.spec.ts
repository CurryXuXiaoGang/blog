/**
 * e2e tests for bylines, the author page and the author card (author-profile, post-listing).
 *
 * Every test empties the tables it filled: the other specs assert against an empty database.
 */
import AxeBuilder from '@axe-core/playwright'
import { test, expect, type Page } from '@playwright/test'
import { signIn } from './auth'
import {
  addWriter,
  clearAuthors,
  clearPosts,
  compose,
  removeWriter,
  seedAuthor,
  seedPosts,
  type SeedPost,
} from './seed'
import { expectNoOverlap, expectTapTarget } from './tap'

const INTRO = '这是 curry 的个人博客，记录技术思考与学习笔记。'
const BIO = '写数据库与缓存。'
const LIN = 'e2e-author-linyi'

const post = (slug: string, title: string, day: number, more?: Partial<SeedPost>): SeedPost => ({
  slug,
  title,
  publishedAt: new Date(Date.UTC(2026, 10, day)).toISOString(),
  ...more,
})

/** The owner has one published post; 林一 has two, a draft and one taken down. */
function seedTwoAuthors(name = '林一', bio = BIO): void {
  seedAuthor({ userId: LIN, handle: 'linyi', name, bio })
  seedPosts([
    post('owner', '站长的一篇', 1),
    post('lin-1', '缓存笔记', 2, { userId: LIN }),
    post('lin-2', '索引笔记', 3, { userId: LIN }),
    post('lin-draft', '草稿', 4, { userId: LIN, status: 'draft' }),
    post('lin-gone', '下线', 5, { userId: LIN, status: 'unpublished' }),
  ])
}

const heading = (page: Page) => page.getByRole('heading', { level: 1 })
const authorCard = (page: Page) => page.locator('main div:has(> h1) + div')
const titles = (page: Page) => page.locator('main li h2')
const listByline = (page: Page) =>
  page.locator('main section li').first().getByRole('link', { name: '林一' })
const articleByline = (page: Page) =>
  page.locator('article header').getByRole('link', { name: '林一' })

const hasNoHorizontalScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)

async function seriousViolations(page: Page): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page }).analyze()
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => v.id)
}

test.afterEach(() => {
  clearPosts()
  clearAuthors()
})

test('首页作者列表 / 从首页到作者主页再到文章', async ({ page }) => {
  seedTwoAuthors()
  await page.goto('/')

  const card = authorCard(page)
  await expect(card.getByRole('heading', { level: 2, name: '作者' })).toBeVisible()
  await expect(card.getByText('这里记录技术思考与学习笔记。')).toBeVisible()
  await expect(card.getByRole('listitem')).toHaveText(['curry1 篇', '林一2 篇'])

  await card.getByRole('link', { name: '林一' }).click()
  await expect(page).toHaveURL('/authors/linyi/')
  await expect(page).toHaveTitle('林一 · curryxu')
  await expect(heading(page)).toHaveText('林一')
  await expect(page.getByText(BIO)).toBeVisible()
  await expect(page.getByText('2 篇', { exact: true })).toBeVisible()
  await expect(titles(page)).toHaveText(['索引笔记', '缓存笔记'])

  await page.getByRole('link', { name: '索引笔记' }).click()
  await expect(page).toHaveURL('/posts/lin-2/')
  await articleByline(page).click()
  await expect(page).toHaveURL('/authors/linyi/')
})

test('首页最新文章列表 / 署名链接到作者主页', async ({ page }) => {
  seedTwoAuthors()
  await page.goto('/')
  await listByline(page).click()

  await expect(page).toHaveURL('/authors/linyi/')
  await expect(heading(page)).toHaveText('林一')
})

test('首页作者列表 / 只有站长', async ({ page }) => {
  seedPosts([post('owner', '站长的一篇', 1)])
  await page.goto('/')

  const card = authorCard(page)
  await expect(card).toHaveText(`curry${INTRO}`)
  await expect(card.getByRole('link', { name: 'curry' })).toHaveAttribute('href', '/authors/curry/')
})

test('作者主页 / 站长的初始资料与分页', async ({ page, request }) => {
  seedPosts(Array.from({ length: 11 }, (_, i) => post(`post-${i + 1}`, `文章 ${i + 1}`, i + 1)))
  await page.goto('/authors/curry/')
  await expect(heading(page)).toHaveText('curry')
  await expect(titles(page)).toHaveCount(10)

  await page.getByRole('link', { name: '下一页' }).click()
  await expect(page).toHaveURL('/authors/curry/?page=2')
  await expect(titles(page)).toHaveText(['文章 1'])
  for (const value of ['3', '0', 'abc']) {
    const status = (await request.get(`/authors/curry/?page=${value}`)).status()
    expect.soft(status, value).toBe(404)
  }
})

test('作者主页 / 还没有已发布文章', async ({ page }) => {
  seedAuthor({ userId: LIN, handle: 'linyi', name: '林一' })
  const response = await page.goto('/authors/linyi/')

  expect(response?.status()).toBe(200)
  await expect(page.getByText('还没有已发布的文章')).toBeVisible()
  await page.locator('main').getByRole('link', { name: '回到博客首页' }).click()
  await expect(page).toHaveURL('/')
})

test('作者主页 / 不存在的地址', async ({ page, request }) => {
  for (const path of ['/authors/nobody/', '/authors/CURRY/', `/authors/${'a'.repeat(31)}/`]) {
    const response = await page.goto(path)
    expect(response?.status(), path).toBe(404)
    await expect(heading(page)).toHaveText('页面不存在')
  }
  const moved = await request.get('/authors/curry?page=1', { maxRedirects: 0 })
  expect(moved.status()).toBe(301)
  expect(moved.headers()['location']).toMatch(/\/authors\/curry\/\?page=1$/)
})

test('作者主页 / 读取失败', async ({ page }) => {
  // Stopping and restarting a container, with its health check, takes a while.
  test.setTimeout(120_000)
  compose(['stop', 'api'])
  try {
    const response = await page.goto('/authors/curry/')
    expect(response?.status()).toBe(503)
    await expect(page.getByText('文章暂时读不出来，请稍后重试')).toBeVisible()
    await expect(page.getByRole('link', { name: '重试' })).toHaveAttribute(
      'href',
      '/authors/curry/',
    )
  } finally {
    compose(['up', '-d', '--wait', 'api'])
  }
})

test.describe('作者主页 / 英文界面', () => {
  test.use({ locale: 'en-US' })

  test('界面文字是英文，笔名与简介保持原文', async ({ page }) => {
    seedTwoAuthors()
    await page.goto('/authors/linyi/')

    await expect(heading(page)).toHaveText('林一')
    await expect(page.getByText(BIO)).toBeVisible()
    await expect(page.getByText('2 posts', { exact: true })).toBeVisible()
  })
})

test('首页作者列表 / 320px 宽没有横向滚动', async ({ page }) => {
  seedTwoAuthors('W'.repeat(30), 'b'.repeat(100))
  await page.setViewportSize({ width: 320, height: 640 })
  for (const path of ['/', '/authors/linyi/', '/posts/lin-1/']) {
    await page.goto(path)
    await expect(heading(page)).toBeVisible()
    expect(await hasNoHorizontalScroll(page), path).toBe(true)
  }
})

test.describe('首页最新文章列表 / 触屏', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

  test('署名链接与作者卡片链接不小于 44×44', async ({ page }) => {
    seedTwoAuthors()
    await page.goto('/')
    await expectTapTarget(page, listByline(page))
    for (const name of ['curry', '林一']) {
      await expectTapTarget(page, authorCard(page).getByRole('link', { name }))
    }

    await page.goto('/posts/lin-2/')
    await expectTapTarget(page, articleByline(page))
  })
})

test('文章结构化数据 / 字段取值：author 是笔名与作者主页', async ({ request, baseURL }) => {
  seedTwoAuthors()

  const html = await (await request.get('/posts/lin-1/')).text()
  const block = /<script type="application\/ld\+json">(.*?)<\/script>/s.exec(html)![1]!

  expect(JSON.parse(block)).toMatchObject({
    author: { '@type': 'Person', name: '林一', url: `${baseURL}/authors/linyi/` },
  })
})

test('作者主页的元信息 / 不存在或关闭：带 noindex，没有 canonical', async ({ request }) => {
  const response = await request.get('/authors/nobody/')
  const html = await response.text()

  expect(response.status()).toBe(404)
  expect(html).toMatch(/<meta name="robots" content="noindex/)
  expect(html).not.toContain('rel="canonical"')
})

/** Posts alike enough to be found together and to be each other's related posts. */
function seedAlikePosts(name: string): void {
  seedAuthor({ userId: LIN, handle: 'linyi', name })
  const about = (slug: string, title: string, day: number, userId?: string) =>
    post(slug, title, day, { userId, body: '数据库索引让查询更快，缓存失效以后要重建索引。' })
  seedPosts([
    about('jia', '数据库索引与缓存', 1, LIN),
    about('yi', '数据库索引的代价', 2),
    about('bing', '数据库索引怎么选', 3, LIN),
    post('cook', '做饭', 4, { body: '先洗米，再下锅。' }),
  ])
}

const BYLINE_PAGES = [
  { what: '搜索', path: `/search?q=${encodeURIComponent('索引')}`, within: 'main', bylines: 3 },
  {
    what: '相关文章',
    path: '/posts/jia/',
    within: 'section[aria-labelledby="related-posts"]',
    bylines: 2,
  },
]

for (const width of [390, 320]) {
  test.describe(`搜索结果与相关文章署名 / 触屏 ${width}px`, () => {
    test.use({ viewport: { width, height: 844 }, hasTouch: true })

    for (const { what, path, within, bylines } of BYLINE_PAGES) {
      test(`${what}带笔名：署名链接不小于 44×44，不压住标题链接`, async ({ page }) => {
        seedAlikePosts('林一')
        await page.goto(path)
        const list = page.locator(`${within} ul`).last()
        const authors = list.locator('a[href^="/authors/"]')
        const titleLinks = await list.locator('a[href^="/posts/"]').all()

        await expect(authors).toHaveCount(bylines)
        expect(titleLinks).toHaveLength(bylines)
        for (const author of await authors.all()) {
          await expectTapTarget(page, author)
          for (const title of titleLinks) await expectNoOverlap(author, title)
        }
        expect(await hasNoHorizontalScroll(page)).toBe(true)
      })
    }
  })
}

test('搜索结果与相关文章署名 / 320px 宽最长笔名没有横向滚动', async ({ page }) => {
  seedAlikePosts('W'.repeat(30))
  await page.setViewportSize({ width: 320, height: 640 })
  for (const { path, within, bylines } of BYLINE_PAGES) {
    await page.goto(path)
    await expect(page.locator(`${within} ul a[href="/authors/linyi/"]`).first()).toBeVisible()
    await expect(page.locator(`${within} ul`).last().locator('a[href^="/authors/"]')).toHaveCount(
      bylines,
    )
    expect(await hasNoHorizontalScroll(page), path).toBe(true)
  }
})

test.describe('维护自己的资料', () => {
  test('改笔名与简介后公开页面跟着变', async ({ context, page }) => {
    seedPosts([post('owner', '站长的一篇', 1)])
    await signIn(context, 'author')
    await page.setViewportSize({ width: 320, height: 640 })
    await page.goto('/write')
    await page.getByRole('link', { name: '我的主页' }).click()
    await expect(page).toHaveURL('/write/profile')

    const name = page.getByRole('textbox', { name: '笔名' })
    const bio = page.getByRole('textbox', { name: '简介' })
    const save = page.getByRole('button', { name: '保存' })
    await expect(name).toHaveValue('curry')
    try {
      await name.fill('已注销的作者')
      await save.click()
      await expect(page.locator('main').getByRole('alert')).toContainText('这个笔名是保留名')
      await expect(name).toHaveValue('已注销的作者')

      await name.fill('curry 改名')
      await bio.fill(BIO)
      await save.click()
      await expect(page.locator('main form').getByRole('status')).toHaveText('已保存')
      expect(await hasNoHorizontalScroll(page)).toBe(true)
      expect(await seriousViolations(page)).toEqual([])

      await page.goto('/authors/curry/')
      await expect(heading(page)).toHaveText('curry 改名')
      await expect(page.getByText(BIO)).toBeVisible()
    } finally {
      // The other specs expect the profile the migration made.
      await page.goto('/write/profile')
      await name.fill('curry')
      await bio.fill('')
      await save.click()
      await expect(page.locator('main form').getByRole('status')).toHaveText('已保存')
    }
  })

  test('编辑页写明署名与草稿谁能看到', async ({ context, page }) => {
    await signIn(context, 'author')
    await page.goto('/write/edit')

    await expect(page.getByText('发布后署名「curry」')).toBeVisible()
    await expect(page.getByText('网站上别人看不到你的草稿')).toBeVisible()
  })

  test('其他作者的编辑页写明通过后署名，以及提交后站长能看到', async ({ context, page }) => {
    seedAuthor({ userId: LIN, handle: 'linyi', name: '林一' })
    addWriter(LIN)
    try {
      await signIn(context, 'writer', { account: LIN })
      await page.goto('/write/edit')

      await expect(page.getByText('通过后署名「林一」')).toBeVisible()
      await expect(page.getByText('提交审核后站长能看到提交的那一版')).toBeVisible()
      await expect(page.getByText('网站上别人看不到你的草稿')).toHaveCount(0)
    } finally {
      removeWriter(LIN)
    }
  })
})

for (const scheme of ['light', 'dark'] as const) {
  test(`作者主页 / 无障碍检查 — ${scheme}`, async ({ page }) => {
    seedTwoAuthors()
    seedAuthor({ userId: 'e2e-author-none', handle: 'nobody-yet', name: '王二' })
    await page.emulateMedia({ colorScheme: scheme })
    for (const path of ['/', '/authors/linyi/', '/authors/nobody-yet/', '/posts/lin-1/']) {
      await page.goto(path)
      await expect(heading(page)).toBeVisible()
      expect(await seriousViolations(page), path).toEqual([])
    }
  })
}
