/**
 * e2e tests for bylines, the author page and the author card (author-profile, post-listing).
 *
 * Every test empties the tables it filled: the other specs assert against an empty database.
 */
import AxeBuilder from '@axe-core/playwright'
import { test, expect, type Locator, type Page } from '@playwright/test'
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
  const theirs = await page.goto('/authors/linyi/')
  expect(theirs?.status()).toBe(404)
  await expect(heading(page)).toHaveText('页面不存在')
  await expect(page.getByText('林一')).toHaveCount(0)

  const response = await page.goto('/authors/curry/')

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

/** The view count and the buttons load in the browser, and push down what is below them. */
async function waitForPostExtras(page: Page): Promise<void> {
  await expect(page.getByRole('article').getByText(/^阅读 [\d,]+$/)).toBeVisible()
  await expect(page.getByRole('group', { name: '点赞和收藏' })).toBeVisible()
}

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
        if (path.startsWith('/posts/')) await waitForPostExtras(page)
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
    await page.emulateMedia({ colorScheme: scheme })
    // the site owner's page while it is still empty: only the owner has one without a post
    await page.goto('/authors/curry/')
    await expect(page.getByText('还没有已发布的文章')).toBeVisible()
    expect(await seriousViolations(page), 'empty author page').toEqual([])

    seedTwoAuthors()
    for (const path of ['/', '/authors/linyi/', '/posts/lin-1/']) {
      await page.goto(path)
      await expect(heading(page)).toBeVisible()
      expect(await seriousViolations(page), path).toEqual([])
    }
  })
}

/** The left edge of each rendered line of the element's text, not of its box. */
const lineLefts = (locator: Locator) =>
  locator.evaluate((el) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    const lines = new Map<number, number>()
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const range = document.createRange()
      range.selectNodeContents(node)
      for (const { top, left, width } of range.getClientRects()) {
        const line = Math.round(top)
        if (width) lines.set(line, Math.min(lines.get(line) ?? Infinity, left))
      }
    }
    return [...lines.values()]
  })

async function expectAligned(what: string, name: Locator, reference: Locator): Promise<void> {
  const lines = await lineLefts(name)
  const left = Math.min(...(await lineLefts(reference)))
  console.log(`left ${what}: name ${lines.join(', ')} / reference ${left}`)
  expect.soft(lines.length, `${what}: 名字没有文字`).toBeGreaterThan(0)
  for (const line of lines) {
    expect.soft(Math.abs(line - left), `${what}: 名字与标题左边之差`).toBeLessThanOrEqual(1)
  }
}

/** The area that takes a tap, probed from the link's centre out to each edge. */
async function hitRect(page: Page, link: Locator) {
  await link.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'nearest' }))
  return link.evaluate((el) => {
    const box = el.getBoundingClientRect()
    const cx = box.left + box.width / 2
    const cy = box.top + box.height / 2
    const reach = (dx: number, dy: number) => {
      let distance = 0
      const hits = (d: number) =>
        document.elementFromPoint(cx + dx * d, cy + dy * d)?.closest('a, button') === el
      while (distance < 500 && hits(distance + 0.25)) distance += 0.25
      return distance
    }
    return {
      left: cx - reach(-1, 0),
      right: cx + reach(1, 0),
      top: cy - reach(0, -1),
      bottom: cy + reach(0, 1),
    }
  })
}

/** At least 44×44 to tap, and clear of every title and tag link of the page. */
async function expectOwnTapArea(page: Page, what: string, link: Locator): Promise<void> {
  const hit = await hitRect(page, link)
  const width = hit.right - hit.left
  const height = hit.bottom - hit.top
  console.log(`tap ${what}: ${width}×${height}`)
  expect.soft(width, `${what}: 点击范围宽度`).toBeGreaterThanOrEqual(43.5)
  expect.soft(height, `${what}: 点击范围高度`).toBeGreaterThanOrEqual(43.5)
  let checked = 0
  for (const other of await page.locator('main a[href^="/posts/"], main a[href^="/tags?"]').all()) {
    const box = await other.boundingBox()
    // Hidden links, such as the other width's table of contents, have no box.
    if (!box) continue
    checked += 1
    const overlaps =
      hit.left < box.x + box.width &&
      box.x < hit.right &&
      hit.top < box.y + box.height &&
      box.y < hit.bottom
    expect.soft(overlaps, `${what}: 压住了 ${await other.getAttribute('href')}`).toBe(false)
  }
  expect.soft(checked, `${what}: 没有找到标题或标签链接`).toBeGreaterThan(0)
}

test.describe('作者名字的对齐与点击范围', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

  const NAMED = 'a[href="/authors/linyi/"]'
  const about = (slug: string, title: string, day: number, userId?: string) =>
    post(slug, title, day, {
      userId,
      tags: ['索引'],
      body: '数据库索引让查询更快，缓存失效以后要重建索引。',
    })

  for (const [kind, name] of [
    ['一字笔名', '一'],
    ['30 字笔名', '名'.repeat(30)],
  ] as const) {
    test(`${kind}：名字与标题左对齐，页面没有横向滚动`, async ({ page }) => {
      // Every place the name shows up is measured in one run.
      test.setTimeout(90_000)
      const single = name.length === 1

      const open = async (path: string) => {
        await page.goto(path)
        await expect(page.locator(`main ${NAMED}`).first()).toBeVisible()
        expect.soft(await hasNoHorizontalScroll(page), `${path} 横向滚动`).toBe(true)
      }
      const measure = async (what: string, link: Locator, reference: Locator) => {
        await expectAligned(what, link, reference)
        if (single) await expectOwnTapArea(page, what, link)
      }
      const measureList = async (what: string, items: Locator, count: number) => {
        const named = items.filter({ has: page.locator(NAMED) })
        await expect(named).toHaveCount(count)
        for (const [i, item] of (await named.all()).entries()) {
          const title = item.locator('a[href^="/posts/"]').first()
          await measure(`${what} ${i + 1}`, item.locator(NAMED), title)
        }
      }
      const card = authorCard(page)
      const measureCard = (what: string) =>
        measure(what, card.locator(NAMED), card.locator('p').first())

      seedAuthor({ userId: LIN, handle: 'linyi', name })
      seedPosts([
        about('jia', '数据库索引与缓存', 1, LIN),
        about('bing', '数据库索引怎么选', 3, LIN),
      ])
      await open('/')
      await expect(card.getByRole('listitem')).toHaveCount(0)
      await measureCard('作者卡片（一位）')

      seedPosts([about('yi', '数据库索引的代价', 2), post('cook', '做饭', 4, { body: '先洗米。' })])
      await open('/')
      await expect(card.getByRole('listitem')).toHaveCount(2)
      await measureCard('作者卡片（两位）')
      await measureList('首页列表', page.locator('main section li'), 2)

      await open(`/tags?name=${encodeURIComponent('索引')}`)
      await measureList('标签页', page.locator('main li'), 2)
      await open('/archive?month=2026-11')
      await measureList('归档页', page.locator('main li'), 2)
      await open(`/search?q=${encodeURIComponent('索引')}`)
      await measureList('搜索结果', page.locator('main li'), 2)

      await open('/posts/jia/')
      await waitForPostExtras(page)
      const related = page.locator('section[aria-labelledby="related-posts"] li')
      await measureList('相关文章', related, 1)
      await measure('文章页标题下', page.locator(`article header ${NAMED}`), heading(page))
      await measure(
        '关于作者',
        page.locator(`section[aria-labelledby="about-author"] ${NAMED}`),
        page.locator('#about-author'),
      )

      await page.goto('/authors/linyi/')
      expect.soft(await hasNoHorizontalScroll(page), '作者主页横向滚动').toBe(true)
      await measureList('作者主页列表', page.locator('main li'), 2)
      await expectAligned('作者主页 h1', heading(page), page.getByText('2 篇', { exact: true }))
    })
  }
})

test('作者名字的对齐与点击范围 / 桌面宽度的文章页不扩大作者链接', async ({ page }) => {
  seedTwoAuthors()
  await page.setViewportSize({ width: 1024, height: 768 })
  await page.goto('/posts/lin-1/')

  const links = page.locator(
    ':is(article header, section[aria-labelledby="about-author"]) a[href="/authors/linyi/"]',
  )
  await expect(links).toHaveCount(2)
  for (const link of await links.all()) {
    expect(await link.evaluate((el) => getComputedStyle(el, '::after').content)).toBe('none')
  }
})

// Guard tests, passing as written: what the site serves to anyone never holds an account id.
test.describe('公开接口不带账号信息', () => {
  // Also a prefix of LIN, so one check covers both seeded accounts.
  const OWNER = 'e2e-author'

  const about = (slug: string, title: string, day: number, userId?: string) =>
    post(slug, title, day, {
      userId,
      tags: ['索引'],
      body: '数据库索引让查询更快，缓存失效以后要重建索引。',
    })

  function seed(): void {
    seedAuthor({ userId: LIN, handle: 'linyi', name: '林一', bio: BIO })
    seedPosts([
      about('jia', '数据库索引与缓存', 1, LIN),
      about('yi', '数据库索引的代价', 2),
      about('bing', '数据库索引怎么选', 3, LIN),
      post('cook', '做饭', 4, { body: '先洗米，再下锅。' }),
    ])
  }

  test('公开接口不带账号信息：页面、订阅源与站点地图', async ({ request }) => {
    seed()
    const byline = 'href="/authors/linyi/"'
    const expected: [string, string[]][] = [
      // with two authors the home card lists names and post counts, no bio
      ['/', ['林一', byline]],
      [`/tags?name=${encodeURIComponent('索引')}`, ['林一', byline]],
      ['/archive?month=2026-11', ['林一', byline]],
      ['/authors/linyi/', ['林一', BIO, '数据库索引与缓存']],
      [`/search?q=${encodeURIComponent('索引')}`, ['林一', byline]],
      // the related posts and the card about the author are part of the article page
      ['/posts/jia/', ['林一', byline, BIO, 'related-posts', '数据库索引怎么选']],
      ['/feed.xml', ['<name>林一</name>', '<name>curry</name>']],
      ['/sitemap.xml', ['/authors/linyi/</loc>', '/authors/curry/</loc>']],
    ]
    for (const [path, shown] of expected) {
      const response = await request.get(path)
      expect(response.status(), path).toBe(200)
      // the whole document: head metadata, JSON-LD and the data sent along for hydration
      const text = await response.text()
      for (const part of shown) expect(text, path).toContain(part)
      expect(text, path).not.toContain(OWNER)
    }
  })

  test('公开接口不带账号信息：文章结构化数据的 author 只有三项', async ({ request, baseURL }) => {
    seed()

    const html = await (await request.get('/posts/jia/')).text()
    const block = /<script type="application\/ld\+json">(.*?)<\/script>/s.exec(html)![1]!

    expect((JSON.parse(block) as { author: unknown }).author).toStrictEqual({
      '@type': 'Person',
      name: '林一',
      url: `${baseURL}/authors/linyi/`,
    })
  })
})
