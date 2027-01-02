/**
 * e2e tests for the home page post list (post-listing; site-shell / 链接可辨识).
 *
 * Every test that inserts posts empties the tables afterwards: the other specs
 * assert against an empty database.
 */
import { randomUUID } from 'node:crypto'
import AxeBuilder from '@axe-core/playwright'
import { test, expect, type Locator, type Page } from '@playwright/test'
import { signIn } from './auth'
import { approve, giveBack } from './reviews'
import {
  addWriter,
  clearAuthors,
  clearPosts,
  clearWorkingCopies,
  compose,
  removeWriter,
  openWriting,
  restoreSwitches,
  seedAuthor,
  seedLikes,
  seedPosts,
  setSwitches,
  setViews,
  type SeedPost,
} from './seed'
import { expectNoOverlap, expectTapTarget } from './tap'

const UNREADABLE = '文章暂时读不出来，请稍后重试'
const SCHEMES = ['light', 'dark'] as const

const PALETTE = {
  light: {
    fg: 'rgb(15, 16, 17)',
    fg2: 'rgb(91, 96, 104)',
    muted: 'rgb(107, 112, 120)',
    surfaceWarm: 'rgb(243, 244, 245)',
    surface: 'rgb(255, 255, 255)',
    border: 'rgb(230, 230, 230)',
    accent: 'rgb(79, 106, 240)',
    accentText: 'rgb(63, 87, 212)',
  },
  dark: {
    fg: 'rgb(247, 248, 248)',
    fg2: 'rgb(208, 214, 224)',
    muted: 'rgb(138, 143, 152)',
    surfaceWarm: 'rgb(35, 36, 39)',
    surface: 'rgb(25, 26, 27)',
    border: 'rgb(35, 37, 42)',
    accent: 'rgb(130, 150, 247)',
    accentText: 'rgb(130, 150, 247)',
  },
}

const THREE: SeedPost[] = [
  { slug: 'first', title: '第一篇', publishedAt: '2026-12-12T04:00:00Z' },
  { slug: 'second', title: '第二篇', publishedAt: '2026-12-20T04:00:00Z' },
  { slug: 'third', title: '第三篇', publishedAt: '2026-12-27T04:00:00Z' },
]

/** Posts 1 to n, a day apart; post n is the newest. */
function numbered(n: number): SeedPost[] {
  return Array.from({ length: n }, (_, i) => ({
    slug: `post-${i + 1}`,
    title: `文章 ${i + 1}`,
    publishedAt: new Date(Date.UTC(2026, 10, 1 + i)).toISOString(),
  }))
}

const listCard = (page: Page) => page.locator('main section')
const categories = (page: Page) => page.getByRole('navigation', { name: '分类' })
const sortNav = (page: Page) => listCard(page).getByRole('navigation', { name: '排序' })
const items = (page: Page) => listCard(page).getByRole('listitem')
// Each item also has a byline link: the suite runs with author profiles on.
const titleLink = (item: Locator) => item.getByRole('heading').getByRole('link')
const titleLinks = (page: Page) => titleLink(items(page))

async function box(locator: Locator) {
  const result = await locator.boundingBox()
  expect(result).not.toBeNull()
  return result!
}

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

// ─── 首页最新文章列表 ──────────────────────────────────────────────────────────

test('首页最新文章列表 / 按发布时间倒序，不含草稿与下线文章', async ({ page }) => {
  seedPosts([
    ...THREE,
    { slug: 'draft', title: '草稿', status: 'draft' },
    { slug: 'gone', title: '下线', status: 'unpublished', publishedAt: '2026-12-25T04:00:00Z' },
  ])
  await page.goto('/')

  await expect(page.locator('h1')).toHaveText('博客')
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('最新文章')
  await expect(titleLinks(page)).toHaveText(['第三篇', '第二篇', '第一篇'])
  const newest = items(page).first()
  await expect(newest.getByRole('link')).toHaveCount(2)
  await expect(titleLink(newest)).toHaveAttribute('href', '/posts/third/')
  await expect(newest.getByRole('link', { name: 'curry' })).toHaveAttribute(
    'href',
    '/authors/curry/',
  )
  await expect(newest).toContainText('第三篇的摘要')
  await expect(newest.locator('time')).toHaveCount(0)
  await expect(newest).not.toContainText(/2026-12-27|分钟读完/)
})

test('首页最新文章列表 / 日期按上海时区', async ({ page }) => {
  seedPosts([{ slug: 'late', title: '晚上发的', publishedAt: '2026-12-26T17:00:00Z' }])
  await page.goto('/')
  await expect(items(page)).toHaveCount(1)
  await expect(items(page).locator('time')).toHaveCount(0)
  await expect(items(page)).not.toContainText(/2026-12-2[67]/)

  await page.goto('/archive')
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('2026 年 12 月')
  await expect(page.locator('main li time')).toHaveText('2026-12-27')
})

test.describe('首页最新文章列表 / 触屏', () => {
  test.use({ viewport: { width: 375, height: 720 }, hasTouch: true })

  test('首页最新文章列表 / 不靠下划线也能辨认标题', async ({ page }) => {
    seedPosts(THREE.slice(0, 2))
    await page.goto('/')

    await expect(items(page)).toHaveCount(2)
    const item = items(page).first()
    const link = titleLink(item)
    const summary = item.getByText('第二篇的摘要')
    await expect(link).toHaveCSS('font-weight', '600')
    const fontSize = (locator: Locator) =>
      locator.evaluate((el) => parseFloat(window.getComputedStyle(el).fontSize))
    expect(await fontSize(link)).toBeGreaterThan(await fontSize(summary))
    // The title is the first line of its item.
    expect((await box(link)).y).toBeLessThan((await box(summary)).y)
    expect(Math.abs((await box(link)).y - (await box(item)).y)).toBeLessThanOrEqual(24)

    const second = items(page).nth(1)
    await expect(second).toHaveCSS('border-top-width', '1px')
    await expect(second).toHaveCSS('border-top-style', 'solid')
    await expect(item).toHaveCSS('border-top-width', '0px')

    await link.tap()
    await expect(page).toHaveURL(/\/posts\/second\/$/)
  })
})

test('首页最新文章列表 / 标题字重只用 600', async ({ page }) => {
  seedPosts(THREE.slice(0, 1))
  await page.goto('/')

  await expect(items(page).getByRole('heading', { level: 3 })).toHaveCSS('font-weight', '600')
})

test('首页最新文章列表 / 手机上一行与两行标题的间距一样，点击高度不小于 44px', async ({ page }) => {
  const short = '短标题'
  const long = '这是一篇标题比较长的文章，在手机上需要换成两行才能放得下'
  seedPosts([
    { slug: 'short', title: short, publishedAt: '2026-12-27T04:00:00Z' },
    { slug: 'long', title: long, publishedAt: '2026-12-20T04:00:00Z' },
  ])
  await page.setViewportSize({ width: 375, height: 800 })
  await page.goto('/')
  await expect(titleLinks(page)).toHaveText([short, long])

  const measure = (index: number) =>
    items(page)
      .nth(index)
      .evaluate((item) => {
        const link = item.querySelector('a')!
        const range = document.createRange()
        range.selectNodeContents(link)
        const lines = [...range.getClientRects()]
        const inner =
          item.getBoundingClientRect().top +
          parseFloat(window.getComputedStyle(item).borderTopWidth)
        return {
          lines: lines.length,
          height: link.getBoundingClientRect().height,
          above: lines[0]!.top - inner,
          below: item.querySelector('p')!.getBoundingClientRect().top - lines.at(-1)!.bottom,
        }
      })
  const one = await measure(0)
  const two = await measure(1)

  expect([one.lines, two.lines]).toEqual([1, 2])
  expect(one.height).toBeGreaterThanOrEqual(44)
  expect(two.height).toBeGreaterThanOrEqual(44)
  expect(Math.abs(one.above - two.above), `above ${one.above} ${two.above}`).toBeLessThanOrEqual(1)
  expect(Math.abs(one.below - two.below), `below ${one.below} ${two.below}`).toBeLessThanOrEqual(1)
  // And the title sits evenly between the divider and the summary.
  expect(Math.abs(one.above - one.below), `${one.above} ${one.below}`).toBeLessThanOrEqual(1)
})

// ─── 首页的浏览器标签标题 ──────────────────────────────────────────────────────

const HOME_TAB = '博客 · curryxu'

test('首页的浏览器标签标题 / 首页与分页', async ({ page }) => {
  seedPosts(numbered(11))
  for (const path of ['/', '/?page=2']) {
    await page.goto(path)
    await expect(page, path).toHaveTitle(HOME_TAB)
  }
})

test('首页的浏览器标签标题 / 打不开的分页地址', async ({ page }) => {
  seedPosts(numbered(11))
  for (const path of ['/?page=999', '/?page=3', '/?page=abc', '/?page=0']) {
    const response = await page.goto(path)
    expect(response!.status(), path).toBe(404)
    await expect(page, path).toHaveTitle('curryxu')
  }
})

test('首页的浏览器标签标题 / 其他页面不变', async ({ page, context }) => {
  seedPosts([{ slug: 'jia', title: '甲', publishedAt: '2026-12-12T04:00:00Z' }])
  await signIn(context, 'author')
  for (const [path, title] of [
    ['/posts/jia/', '甲'],
    ['/no-such-page', 'curryxu'],
    ['/write', '写作'],
  ] as const) {
    await page.goto(path)
    await expect(page, path).toHaveTitle(title)
  }
})

test.describe('首页的浏览器标签标题 / 英文界面', () => {
  test.use({ locale: 'en-US' })

  const EN_TAB = 'Blog · curryxu'
  const toChinese = (page: Page) => page.getByRole('button', { name: '中文', exact: true })
  const toEnglish = (page: Page) => page.getByRole('button', { name: 'English', exact: true })

  test('首页与分页的标签随语言按钮换', async ({ page }) => {
    seedPosts(numbered(11))
    for (const path of ['/', '/?page=2']) {
      await page.goto(path)
      await expect(page, path).toHaveTitle(EN_TAB)
      await page.waitForLoadState('networkidle')
      await toChinese(page).click()
      await expect(page, path).toHaveTitle(HOME_TAB)
      await toEnglish(page).click()
      await expect(page, path).toHaveTitle(EN_TAB)
    }
  })

  test('不换页面回到首页后标签仍随语言按钮换', async ({ page }) => {
    seedPosts(THREE.slice(0, 1))
    await page.goto('/posts/first/')
    await page.waitForLoadState('networkidle')
    // Gone after a full page load.
    await page.evaluate(() => Object.assign(window, { sameDocument: true }))
    const home = (name: string) => page.getByRole('banner').getByRole('link', { name, exact: true })

    await home('Blog').click()
    await expect(page).toHaveURL('/')
    await expect(page).toHaveTitle(EN_TAB)
    await toChinese(page).click()
    await expect(page).toHaveTitle(HOME_TAB)

    // Home to home: Next writes the title again.
    await home('博客').click()
    await page.waitForLoadState('networkidle')
    await expect(page).toHaveTitle(HOME_TAB)
    await toEnglish(page).click()
    await expect(page).toHaveTitle(EN_TAB)

    // Back and forward show pages Next has kept, drawn in the earlier language.
    await page.goBack()
    await expect(page).toHaveURL('/posts/first/')
    await toChinese(page).click()
    await page.goForward()
    await expect(page).toHaveURL('/')
    await page.waitForLoadState('networkidle')
    await expect(page).toHaveTitle(HOME_TAB)
    expect(await page.evaluate(() => 'sameDocument' in window)).toBe(true)
  })

  test('打不开的分页地址仍是站点默认标题', async ({ page }) => {
    seedPosts(numbered(11))
    await page.goto('/?page=999')
    await expect(page).toHaveTitle('curryxu')
    await page.waitForLoadState('networkidle')
    await toChinese(page).click()
    await expect(page).toHaveTitle('curryxu')
  })
})

test('搜索引擎看到的语言 / 地址不随语言变化', async ({ page }) => {
  seedPosts(numbered(11))
  await page.goto('/?page=2')
  await page.waitForLoadState('networkidle')
  await page.getByRole('button', { name: 'English', exact: true }).click()
  await expect(page.getByRole('heading', { level: 2, name: 'Latest posts' })).toBeVisible()
  await expect(page).toHaveURL('/?page=2')
  await expect(page.locator('link[hreflang]')).toHaveCount(0)
})

// ─── 首页版式 ──────────────────────────────────────────────────────────────────

const siteNameX = async (page: Page) => (await box(page.getByRole('link', { name: 'curryxu' }))).x

for (const width of [1280, 1024]) {
  test(`首页版式 / 宽屏两栏 — ${width}px`, async ({ page }) => {
    seedPosts(THREE.slice(0, 1))
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/')
    await expect(items(page)).toHaveCount(1)

    const siteX = await siteNameX(page)
    const title = await box(page.locator('h1'))
    const nav = await box(categories(page))
    const list = await box(listCard(page))
    expect(Math.abs(title.x - siteX)).toBeLessThanOrEqual(1)
    expect(Math.abs(nav.x - siteX)).toBeLessThanOrEqual(1)
    expect(list.x).toBeGreaterThanOrEqual(nav.x + nav.width)
    expect(Math.abs(nav.y - list.y)).toBeLessThanOrEqual(1)
    expect(title.y + title.height).toBeLessThanOrEqual(Math.min(nav.y, list.y))
  })
}

for (const width of [1023, 375]) {
  test(`首页版式 / 窄屏单栏 — ${width}px`, async ({ page }) => {
    seedPosts(THREE.slice(0, 1))
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/')
    await expect(items(page)).toHaveCount(1)

    const siteX = await siteNameX(page)
    const title = await box(page.locator('h1'))
    const nav = await box(categories(page))
    const list = await box(listCard(page))
    for (const part of [title, nav, list]) {
      expect(Math.abs(part.x - siteX)).toBeLessThanOrEqual(1)
    }
    expect(title.y + title.height).toBeLessThanOrEqual(nav.y)
    expect(nav.y + nav.height).toBeLessThanOrEqual(list.y)
    if (width === 375) {
      const search = await box(page.getByRole('search'))
      expect(title.y + title.height).toBeLessThanOrEqual(search.y)
      expect(search.y + search.height).toBeLessThanOrEqual(nav.y)
    }
  })
}

for (const scheme of SCHEMES) {
  test(`首页版式 / 卡片样式 — ${scheme}`, async ({ page }) => {
    seedPosts(THREE.slice(0, 1))
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.emulateMedia({ colorScheme: scheme })
    await page.goto('/')
    await expect(items(page)).toHaveCount(1)

    for (const card of [categories(page), listCard(page)]) {
      await expect(card).toHaveCSS('background-color', PALETTE[scheme].surface)
      for (const side of ['top', 'right', 'bottom', 'left']) {
        await expect(card).toHaveCSS(`border-${side}-width`, '1px')
        await expect(card).toHaveCSS(`border-${side}-style`, 'solid')
        await expect(card).toHaveCSS(`border-${side}-color`, PALETTE[scheme].border)
      }
      await expect(card).toHaveCSS('border-radius', '12px')
      await expect(card).toHaveCSS('box-shadow', 'none')
    }
  })
}

for (const scheme of SCHEMES) {
  test(`首页版式 / 卡片样式：摘要用次级文字色，标题下有通栏分隔线 — ${scheme}`, async ({
    page,
  }) => {
    seedPosts(THREE.slice(0, 1))
    await page.emulateMedia({ colorScheme: scheme })
    await page.goto('/')
    await expect(items(page)).toHaveCount(1)

    const colour = PALETTE[scheme]
    await expect(page.getByText('第一篇的摘要')).toHaveCSS('color', colour.fg2)

    const title = sortNav(page)
    await expect(title).toHaveCSS('border-bottom-width', '1px')
    await expect(title).toHaveCSS('border-bottom-style', 'solid')
    await expect(title).toHaveCSS('border-bottom-color', colour.border)
    // Inside the card's 1px border, the line runs from edge to edge.
    const line = await box(title)
    const card = await box(listCard(page))
    expect(Math.abs(line.x - (card.x + 1))).toBeLessThanOrEqual(0.5)
    expect(Math.abs(line.width - (card.width - 2))).toBeLessThanOrEqual(0.5)
  })
}

for (const [locale, name, first] of [
  ['zh-CN', '分类', ['排行榜', '综合']],
  ['en-US', 'Categories', ['Most read', 'All']],
] as const) {
  test.describe(`分类导航 / 中文界面、英文界面 ${locale}`, () => {
    test.use({ locale })

    test('「排行榜」排在「综合」之前，320px 没有横向滚动', async ({ page }) => {
      seedPosts(THREE.slice(0, 1))
      for (const width of [1280, 320]) {
        await page.setViewportSize({ width, height: 800 })
        await page.goto('/')
        const links = page.getByRole('navigation', { name }).getByRole('link')
        await expect(links.nth(0)).toHaveText(first[0])
        await expect(links.nth(0)).toHaveAttribute('href', '/ranking')
        await expect(links.nth(1)).toHaveText(first[1])
        await expect(links.nth(1)).toHaveAttribute('aria-current', 'page')
        expect(await hasNoHorizontalScroll(page), `${width}px`).toBe(true)
      }
    })
  })
}

test('首页版式 / 阅读顺序不随版式改变', async ({ page }) => {
  seedPosts(THREE.slice(0, 1))
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/')
    await expect(items(page)).toHaveCount(1)

    const order = await page
      .locator('main')
      .locator('h1, form, nav[aria-label="分类"], h2, h3')
      .evaluateAll((elements) => elements.map((el) => el.tagName))
    expect(order, `${width}px`).toEqual(['H1', 'FORM', 'NAV', 'H2', 'H3'])
    await expect(page.locator('main h1'), `${width}px`).toHaveText('博客')
    await expect(page.locator('main h2'), `${width}px`).toHaveText('最新文章')
  }
})

test('首页版式 / 根字号 32px 时分类栏不压住列表', async ({ page }) => {
  seedPosts(THREE.slice(0, 1))
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await page.addStyleTag({ content: 'html { font-size: 32px; }' })
  await expect(page.locator('html')).toHaveCSS('font-size', '32px')

  expect(await hasNoHorizontalScroll(page)).toBe(true)
  const nav = await box(categories(page))
  const list = await box(listCard(page))
  expect(nav.x + nav.width).toBeLessThanOrEqual(list.x)
  // Nothing in the column spills out of it either.
  for (const link of await categories(page).getByRole('link').all()) {
    const item = await box(link)
    expect(item.x + item.width).toBeLessThanOrEqual(nav.x + nav.width)
  }
})

// ─── 首页分页 ──────────────────────────────────────────────────────────────────

test('首页分页 / 第二页', async ({ page }) => {
  seedPosts(numbered(11))
  await page.goto('/')
  await expect(items(page)).toHaveCount(10)
  await expect(page.getByRole('link', { name: '上一页' })).toHaveCount(0)

  await page.getByRole('link', { name: '下一页' }).click()

  await expect(page).toHaveURL(/\/\?page=2$/)
  await expect(titleLinks(page)).toHaveText(['文章 1'])
  await expect(page.getByRole('link', { name: '上一页' })).toBeVisible()
  await expect(page.getByRole('link', { name: '下一页' })).toHaveCount(0)
  await expect(listCard(page).getByText('第 2 页')).toBeVisible()
})

test('首页分页 / 超出范围', async ({ request }) => {
  seedPosts(numbered(11))
  expect((await request.get('/?page=2')).status()).toBe(200)
  for (const value of ['3', '0', 'abc', '100000000000000000000000']) {
    expect.soft((await request.get(`/?page=${value}`)).status(), value).toBe(404)
  }
})

// ─── 空状态与读取失败 ──────────────────────────────────────────────────────────

test('空状态与读取失败 / 没有文章', async ({ page }) => {
  seedPosts([{ slug: 'draft', title: '草稿', status: 'draft' }])
  const response = await page.goto('/')

  expect(response?.status()).toBe(200)
  await expect(listCard(page).getByText('还没有文章')).toBeVisible()
  await expect(items(page)).toHaveCount(0)
  // The two sort tabs and nothing else.
  await expect(listCard(page).getByRole('link')).toHaveText(['最新', '最热'])
})

test('空状态与读取失败 / 文章数据读不到', async ({ page }) => {
  // Stopping and restarting a container, with its health check, takes a while.
  test.setTimeout(120_000)
  compose(['stop', 'api'])
  try {
    const response = await page.goto('/')

    expect(response?.status()).toBe(200)
    await expect(page.locator('h1')).toHaveText('博客')
    // site-shell / 读不到文章时
    await expect(page.getByRole('banner').getByRole('link', { name: 'curryxu' })).toHaveAttribute(
      'href',
      'https://curryxu.com/',
    )
    await expect(page.getByText(/个人博客|学习笔记/)).toHaveCount(0)
    await expect(categories(page).getByRole('link')).toHaveCount(12)
    await expect(listCard(page).getByText(UNREADABLE)).toBeVisible()
    await expect(listCard(page).getByRole('link', { name: '重试' })).toHaveAttribute('href', '/')
  } finally {
    compose(['up', '-d', '--wait', 'api'])
  }

  // With the API back, the link reads the list again.
  await listCard(page).getByRole('link', { name: '重试' }).click()
  await expect(listCard(page).getByText('还没有文章')).toBeVisible()
})

// ─── 链接可辨识：列表标题的例外 ────────────────────────────────────────────────

/** Puts the pointer somewhere that is on no link. */
const moveMouseAway = (page: Page) => page.mouse.move(0, 400)

async function openWithOnePost(page: Page, scheme: (typeof SCHEMES)[number]): Promise<Locator> {
  seedPosts(THREE.slice(0, 1))
  await page.emulateMedia({ colorScheme: scheme })
  await page.goto('/')
  await moveMouseAway(page)
  const link = titleLinks(page)
  await expect(link).toHaveText('第一篇')
  return link
}

test('链接可辨识 / 列表标题静止时', async ({ page }) => {
  const link = await openWithOnePost(page, 'light')
  await expect(link).toHaveCSS('text-decoration-line', 'none')
  await expect(link).toHaveCSS('color', PALETTE.light.fg)

  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(link).toHaveCSS('text-decoration-line', 'none')
  await expect(link).toHaveCSS('color', PALETTE.dark.fg)
})

for (const scheme of SCHEMES) {
  test(`链接可辨识 / 列表标题悬停时出现下划线 — ${scheme}`, async ({ page }) => {
    const link = await openWithOnePost(page, scheme)
    await expect(link).toHaveCSS('text-decoration-line', 'none')
    await link.hover()
    await expect(link).toHaveCSS('text-decoration-line', 'underline')
    await expect(link).toHaveCSS('color', PALETTE[scheme].fg)
  })

  test(`链接可辨识 / 列表标题键盘聚焦时出现下划线 — ${scheme}`, async ({ page }) => {
    const link = await openWithOnePost(page, scheme)
    await expect(link).toHaveCSS('text-decoration-line', 'none')
    // The stops in order: 1 跳到正文, 2 curryxu, 3 博客, 4 我的秘书, 5 每日 AI 新闻, 6 下载,
    // 7 登录, 8 English, 9 the search box, 10 搜索, 11 to 23 the category navigation,
    // 24 最新, 25 最热, 26 the post title. 「登录」 takes the focus only once the answer is in.
    const nav = page.getByRole('navigation', { name: '主导航' })
    await expect(nav.getByRole('link', { name: '登录' })).toBeVisible()
    for (let i = 0; i < 26; i++) await page.keyboard.press('Tab')
    await expect(link).toBeFocused()
    await expect(link).toHaveCSS('text-decoration-line', 'underline')
    await expect(link).toHaveCSS('color', PALETTE[scheme].fg)
    await expect(link).toHaveCSS('outline-style', 'solid')
    await expect(link).toHaveCSS('outline-width', '2px')
    await expect(link).toHaveCSS('outline-color', PALETTE[scheme].accent)
  })
}

test('链接可辨识 / 分页链接不在例外内', async ({ page }) => {
  seedPosts(numbered(11))
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/')
  await moveMouseAway(page)
  const next = page.getByRole('link', { name: '下一页' })
  await expect(next).toHaveCSS('text-decoration-line', 'underline')
  await expect(next).toHaveCSS('color', PALETTE.light.accentText)
})

// ─── 最新与最热页签 ────────────────────────────────────────────────────────────

/** Eleven posts, the older the more liked: the most liked order is the latest one reversed. */
function seedLiked(): void {
  seedPosts(numbered(11))
  for (let n = 1; n <= 11; n++) seedLikes(`post-${n}`, 12 - n)
}

const sortTabs = (page: Page) => sortNav(page).getByRole('link')

test('最新与最热页签 / 最热与翻页', async ({ page }) => {
  seedLiked()
  await page.goto('/')
  await expect(sortTabs(page)).toHaveText(['最新', '最热'])
  await expect(titleLinks(page).first()).toHaveText('文章 11')

  await sortTabs(page).nth(1).click()
  await expect(page).toHaveURL('/?sort=hot')
  await expect(page).toHaveTitle('最热 · curryxu')
  await expect(sortTabs(page).nth(1)).toHaveAttribute('aria-current', 'page')
  await expect(sortTabs(page).nth(0)).not.toHaveAttribute('aria-current')
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('最热文章')
  await expect(titleLinks(page)).toHaveText(numbered(10).map((post) => post.title))

  await page.getByRole('link', { name: '下一页' }).click()
  await expect(page).toHaveURL('/?sort=hot&page=2')
  await expect(titleLinks(page)).toHaveText(['文章 11'])

  await page.goBack()
  await page.goBack()
  await expect(page).toHaveURL('/')
  await expect(sortTabs(page).nth(0)).toHaveAttribute('aria-current', 'page')
  await expect(titleLinks(page).first()).toHaveText('文章 11')
})

for (const scheme of SCHEMES) {
  test(`最新与最热页签 / 手机、样子与无障碍 — ${scheme}`, async ({ page }) => {
    seedLiked()
    await page.emulateMedia({ colorScheme: scheme })
    await page.setViewportSize({ width: 375, height: 800 })
    await page.goto('/?sort=hot')
    await moveMouseAway(page)
    const [latest, hot] = [sortTabs(page).nth(0), sortTabs(page).nth(1)]

    for (const tab of [latest, hot]) {
      const { width, height } = await box(tab)
      expect(width).toBeGreaterThanOrEqual(44)
      expect(height).toBeGreaterThanOrEqual(44)
      await expect(tab).toHaveCSS('text-decoration-line', 'none')
    }
    await expectNoOverlap(latest, hot)
    const colour = PALETTE[scheme]
    await expect(hot).toHaveCSS('color', colour.fg)
    await expect(hot).toHaveCSS('font-weight', '600')
    await expect(hot).toHaveCSS('border-bottom-width', '2px')
    await expect(hot).toHaveCSS('border-bottom-color', colour.accent)
    await expect(latest).toHaveCSS('color', colour.muted)
    await latest.hover()
    await expect(latest).toHaveCSS('text-decoration-line', 'underline')
    await moveMouseAway(page)
    await hot.focus()
    await page.keyboard.press('Shift+Tab')
    await expect(latest).toBeFocused()
    await expect(latest).toHaveCSS('text-decoration-line', 'underline')

    expect(await seriousViolations(page)).toEqual([])
    await page.setViewportSize({ width: 320, height: 640 })
    expect(await hasNoHorizontalScroll(page)).toBe(true)
  })
}

test.describe('最新与最热页签 / 英文界面与标签标题', () => {
  test.use({ locale: 'en-US' })

  test('页签与标签标题是英文', async ({ page }) => {
    seedLiked()
    await page.goto('/?sort=hot')

    const tabs = page.getByRole('navigation', { name: 'Sort' }).getByRole('link')
    await expect(tabs).toHaveText(['Latest', 'Most liked'])
    await expect(page).toHaveTitle('Most liked · curryxu')
    await expect(page.getByRole('heading', { level: 2 })).toHaveText('Most liked posts')
  })
})

// ─── 列表每项的内容 ────────────────────────────────────────────────────────────

const ONE: SeedPost = {
  slug: 'first',
  title: '第一篇',
  tags: ['软件'],
  publishedAt: '2026-12-12T04:00:00Z',
}

const bylineOf = (item: Locator) => item.locator('a[href^="/authors/"]')
const tagsOf = (item: Locator) => item.locator('a[href^="/tags?"]')
/** The small ground a tag's name stands on; the link around it is the tap area. */
const groundOf = (tag: Locator) => tag.locator('span')
/** The elements an item is made of: title, summary and, if there is anything for it, the rest. */
const partsOf = (item: Locator) =>
  item.evaluate((el) => [...el.children].map((child) => child.tagName))

test('列表每项的内容 / 都开着', async ({ page, request }) => {
  seedPosts([ONE])
  setViews('first', 1204)
  seedLikes('first', 46)

  // Without running a script: the numbers are in the HTML the server sends.
  const html = await (await request.get('/')).text()
  for (const part of ['>curry<', '>1.2k<', '>阅读 1,204<', '>46<', '>点赞 46<', '>软件<']) {
    expect.soft(html, part).toContain(part)
  }

  await page.goto('/')
  const item = items(page).first()
  await expect(item.getByRole('link')).toHaveText(['第一篇', 'curry', '软件'])
  await expect(tagsOf(item)).toHaveAttribute('href', `/tags?name=${encodeURIComponent('软件')}`)
  await expect(item.getByText('1.2k', { exact: true })).toBeVisible()
  await expect(item.getByText('46', { exact: true })).toBeVisible()
  await expect(item.locator('time')).toHaveCount(0)
  await expect(item).not.toContainText('分钟读完')
})

/** A test that times out may not get through its `finally`; later spec files need the switches on. */
function restoreSwitchesAfterAll() {
  test.afterAll(() => {
    test.setTimeout(180_000)
    restoreSwitches()
  })
}

for (const profiles of [false, true])
  test.describe(() => {
    restoreSwitchesAfterAll()
    const name = profiles ? '只开作者资料' : '都关着'
    test(`列表每项的内容 / ${name}`, async ({ page }) => {
      // Recreating the api container, with its health check, takes a while.
      test.setTimeout(180_000)
      seedPosts([ONE, { slug: 'second', title: '第二篇', publishedAt: '2026-12-11T04:00:00Z' }])
      // Numbers there are, and none of them is to be shown.
      setViews('first', 1204)
      seedLikes('first', 46)
      const byline = profiles ? ['curry'] : []
      try {
        setSwitches({ profiles, views: false, reactions: false })
        await page.goto('/')
        await expect(items(page)).toHaveCount(2)
        const first = items(page).first()
        const second = items(page).nth(1)

        await expect(first.getByRole('link')).toHaveText(['第一篇', ...byline, '软件'])
        await expect(second.getByRole('link')).toHaveText(['第二篇', ...byline])
        expect(await partsOf(first)).toEqual(['H3', 'P', 'DIV'])
        expect(await partsOf(second)).toEqual(profiles ? ['H3', 'P', 'DIV'] : ['H3', 'P'])
        await expect(items(page).locator('svg, time')).toHaveCount(0)
        // No 0, and no number at all: the titles and summaries here have no digit.
        expect(await listCard(page).getByRole('list').innerText()).not.toMatch(/[0-9]/)

        if (!profiles) {
          // Below its summary the second item has its own padding and nothing else.
          const left = await second.evaluate((item) => {
            const summary = item.querySelector('p')!
            return (
              item.getBoundingClientRect().bottom -
              summary.getBoundingClientRect().bottom -
              parseFloat(getComputedStyle(summary).marginBottom) -
              parseFloat(getComputedStyle(item).paddingBottom)
            )
          })
          expect(Math.abs(left)).toBeLessThanOrEqual(1)
        }
      } finally {
        restoreSwitches()
      }
    })
  })

test('列表每项的内容 / 中文界面', async ({ page }) => {
  seedPosts([ONE])
  setViews('first', 1)
  seedLikes('first', 1)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  const item = items(page).first()

  await expect(item.getByText('阅读 1', { exact: true })).toHaveCount(1)
  await expect(item.getByText('点赞 1', { exact: true })).toHaveCount(1)
  const title = await box(titleLink(item))
  const byline = await box(bylineOf(item))
  expect(Math.abs(byline.x - title.x)).toBeLessThanOrEqual(1)
  const columnRight = await item.evaluate(
    (el) => el.getBoundingClientRect().right - parseFloat(getComputedStyle(el).paddingRight),
  )
  const tag = await box(tagsOf(item))
  expect(Math.abs(tag.x + tag.width - columnRight)).toBeLessThanOrEqual(1)
})

test.describe('列表每项的内容 / 英文界面', () => {
  test.use({ locale: 'en-US' })

  test('数字读作英文，署名与标签保持原文', async ({ page }) => {
    seedPosts([
      ONE,
      { ...ONE, slug: 'second', title: '第二篇', publishedAt: '2026-12-11T04:00:00Z' },
    ])
    setViews('first', 1)
    seedLikes('first', 1)
    setViews('second', 1204)
    seedLikes('second', 46)
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 2 })).toHaveText('Latest posts')
    await expect(items(page)).toHaveCount(2)

    for (const [index, words] of [
      ['1 view', '1 like'],
      ['1,204 views', '46 likes'],
    ].entries()) {
      const item = items(page).nth(index)
      for (const text of words) await expect(item.getByText(text, { exact: true })).toHaveCount(1)
      await expect(bylineOf(item)).toHaveText('curry')
      await expect(tagsOf(item)).toHaveText(['软件'])
    }
    // The titles, summaries and tags are the author's; nothing else in the list is Chinese.
    const rest = await listCard(page)
      .getByRole('list')
      .evaluate((list) => {
        const copy = list.cloneNode(true) as Element
        for (const own of copy.querySelectorAll('h3, p, a[href^="/tags?"]')) own.remove()
        return copy.textContent!
      })
    expect(rest).not.toMatch(/\p{Script=Han}/u)
  })
})

const LONG_TAG = 'abcdefghij'.repeat(3)
const MANY_TAGS = [LONG_TAG, '软件', '硬件', '开发工具', '项目管理']

for (const locale of ['zh-CN', 'en-US']) {
  test.describe(`列表每项的内容 / 手机与无障碍 ${locale}`, () => {
    test.use({ locale, viewport: { width: 320, height: 640 }, hasTouch: true })

    for (const fontSize of ['16px', '32px']) {
      for (const scheme of SCHEMES) {
        test(`320px、根字号 ${fontSize}、${scheme}`, async ({ page }) => {
          const userId = 'e2e-author-linyi'
          const name = '名'.repeat(30)
          seedAuthor({ userId, handle: 'linyi', name })
          seedPosts([{ ...ONE, userId, tags: MANY_TAGS, summary: 'a'.repeat(80) }])
          setViews('first', 1204)
          seedLikes('first', 46)
          await page.emulateMedia({ colorScheme: scheme })
          await page.goto('/')
          await page.addStyleTag({ content: `html { font-size: ${fontSize}; }` })
          await expect(page.locator('html')).toHaveCSS('font-size', fontSize)

          const item = items(page).first()
          await expect(bylineOf(item)).toHaveText(name)
          await expect(tagsOf(item)).toHaveText(MANY_TAGS)
          expect(await hasNoHorizontalScroll(page)).toBe(true)

          const links = [bylineOf(item), ...(await tagsOf(item).all())]
          const tops = await Promise.all(links.slice(1).map(async (tag) => (await box(tag)).y))
          expect(new Set(tops).size, '标签没有换行').toBeGreaterThan(1)
          for (const [i, link] of links.entries()) {
            await expectTapTarget(page, link)
            for (const other of links.slice(i + 1)) await expectNoOverlap(link, other)
          }

          const summary = item.locator('p')
          await expect(summary).toHaveCSS('text-overflow', 'ellipsis')
          const { height, line, cut } = await summary.evaluate((el) => ({
            height: el.getBoundingClientRect().height,
            line: parseFloat(getComputedStyle(el).lineHeight),
            cut: el.scrollWidth > el.clientWidth,
          }))
          expect(cut).toBe(true)
          expect(height).toBeLessThan(line * 1.5)
          expect(await seriousViolations(page)).toEqual([])
        })
      }
    }
  })
}

test.describe('列表每项的内容 / 手机上的标签', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

  test('底色是一行字高的小块，靠右；点击范围仍是 44×44', async ({ page }) => {
    seedPosts([{ ...ONE, tags: ['软件', 'AI'] }])
    await page.goto('/')
    const item = items(page).first()
    await expect(tagsOf(item)).toHaveCount(2)

    for (const tag of await tagsOf(item).all()) {
      expect((await box(groundOf(tag))).height).toBeLessThanOrEqual(28)
      await expectTapTarget(page, tag)
    }
    const last = await box(groundOf(tagsOf(item).last()))
    const columnRight = await item.evaluate((el) => el.getBoundingClientRect().right)
    expect(Math.abs(last.x + last.width - columnRight)).toBeLessThanOrEqual(1)
  })
})

// ─── 没公开的内容不上列表页 ────────────────────────────────────────────────────

const ADMIN_POSTS = '/api/v1/admin/posts'
const SAME_ORIGIN = { Origin: 'http://localhost:3100' }
/** In the title, summary, tags and address of everything that is not public, and nowhere else. */
const HIDDEN = 'hidden-e2e'

/** Saves a version of the writer's post and hands it in for review. */
async function handIn(
  page: Page,
  id: string,
  content: { slug: string; title: string; summary: string; tags: string[] },
) {
  const path = `${ADMIN_POSTS}/${id}`
  const { version } = (await (await page.request.get(path)).json()) as { version: number }
  const saved = await page.request.put(path, {
    headers: SAME_ORIGIN,
    data: { ...content, bodyMarkdown: '示例正文', version },
  })
  expect(saved.status()).toBe(200)
  const sent = await page.request.post(`${path}/submit`, {
    headers: SAME_ORIGIN,
    data: { version: ((await saved.json()) as { version: number }).version },
  })
  expect(sent.status()).toBe(200)
}

/** Publishes a post of the writer's through review, then hands in a change of it. */
async function publishThenChange(page: Page, slug: string, title: string, change: string) {
  const id = randomUUID()
  const made = await page.request.post(ADMIN_POSTS, {
    headers: SAME_ORIGIN,
    data: { id, slug, title, summary: `${title}的摘要`, bodyMarkdown: '示例正文' },
  })
  expect(made.status()).toBe(201)
  await handIn(page, id, { slug, title, summary: `${title}的摘要`, tags: ['公开标签', '硬件'] })
  await approve(title)
  await handIn(page, id, {
    slug,
    title: `${HIDDEN}-${change}-title`,
    summary: `${HIDDEN}-${change}-summary`,
    tags: [`${HIDDEN}-${change}`, '硬件'],
  })
}

test.describe(() => {
  restoreSwitchesAfterAll()

  test('没公开的内容不上列表页 / 草稿、下线、待审核与退回的改动，开关都开和都关', async ({
    page,
    context,
    request,
  }) => {
    // Recreating the api container, with its health check, takes a while.
    test.setTimeout(240_000)
    clearWorkingCopies()
    const writer = `e2e-writer-${randomUUID()}`
    addWriter(writer)
    try {
      // a writer on the list writes only while open writing is on (add-open-writing design D22)
      openWriting(true)
      seedAuthor({ userId: writer, handle: 'linyi', name: '林一' })
      await signIn(context, 'writer', { account: writer })
      await publishThenChange(page, 'public-a', '公开的甲', 'waiting')
      await publishThenChange(page, 'public-b', '公开的乙', 'returned')
      await giveBack(`${HIDDEN}-returned-title`, '示例原因')

      const hidden = (kind: 'draft' | 'gone'): SeedPost => ({
        slug: `${HIDDEN}-${kind}`,
        title: `${HIDDEN}-${kind}-title`,
        summary: `${HIDDEN}-${kind}-summary`,
        tags: [`${HIDDEN}-${kind}`, '硬件'],
        userId: writer,
      })
      // Taken down in the month the archive opens on.
      seedPosts([
        { ...hidden('draft'), status: 'draft' },
        { ...hidden('gone'), status: 'unpublished', publishedAt: new Date().toISOString() },
      ])
      for (const [slug, views, likes] of [
        ['public-a', 11, 2],
        ['public-b', 12, 3],
        [`${HIDDEN}-draft`, 7771, 73],
        [`${HIDDEN}-gone`, 8881, 83],
      ] as const) {
        setViews(slug, views)
        seedLikes(slug, likes)
      }

      // Their numbers, as shown, as read out and as sent along for the browser.
      const numbers =
        />(7\.7k|8\.8k|73|83)<|阅读 (7,771|8,881)|点赞 (73|83)<|(views|likes)\\*":(7771|8881|73|83)\b/

      const check = async (on: boolean) => {
        for (const path of [
          '/',
          '/tags',
          `/tags?name=${encodeURIComponent('公开标签')}`,
          `/tags?name=${encodeURIComponent('硬件')}`,
          '/archive',
          '/authors/linyi/',
        ]) {
          const where = `${path}，开关${on ? '都开' : '都关'}`
          const response = await request.get(path)
          // The author page is there only with profiles on.
          expect(response.status(), where).toBe(!on && path.startsWith('/authors/') ? 404 : 200)
          const html = await response.text()
          expect(html, where).not.toContain(HIDDEN)
          expect(html, where).not.toMatch(numbers)
          // Profiles off: no byline, by the writer's pen name.
          if (!on) expect(html, where).not.toContain('林一')
          if (response.status() !== 200) continue
          // The page did read the list: what is public is there.
          if (path === '/tags') {
            expect(html, where).toContain('公开标签')
            continue
          }
          expect(html, where).toContain('公开的甲')
          expect(html, where).toContain('公开的乙')
          if (on) expect(html, where).toContain('阅读 11<')
          else expect(html, where).not.toMatch(/阅读 [0-9]|点赞 [0-9]/)
        }
        // A tag only they carry opens nothing.
        for (const kind of ['draft', 'gone', 'waiting', 'returned']) {
          const response = await request.get(`/tags?name=${HIDDEN}-${kind}`)
          expect(response.status(), kind).toBe(404)
        }
      }

      await check(true)
      try {
        setSwitches({ profiles: false, views: false, reactions: false })
        await check(false)
      } finally {
        restoreSwitches()
      }
    } finally {
      clearWorkingCopies()
      // The rows of `posts` refer to nothing of the writer's; clearPosts in afterEach takes them.
      removeWriter(writer)
    }
  })
})

test('排行榜 / 没公开的内容不上榜也不进最热：数字再大，名次仍然连续', async ({ page, context }) => {
  // Several posts go through submission and review, and the api container is recreated twice.
  test.setTimeout(180_000)
  clearWorkingCopies()
  const writer = `e2e-writer-${randomUUID()}`
  addWriter(writer)
  try {
    // a writer on the list writes only while open writing is on (add-open-writing design D22)
    openWriting(true)
    seedAuthor({ userId: writer, handle: 'linyi', name: '林一' })
    await signIn(context, 'writer', { account: writer })
    // Handed in and never approved: there is no public post yet, so nothing to count on it.
    const id = randomUUID()
    const pending = { slug: `${HIDDEN}-new`, title: `${HIDDEN}-new-title`, summary: '示例' }
    const made = await page.request.post(ADMIN_POSTS, {
      headers: SAME_ORIGIN,
      data: { id, ...pending, bodyMarkdown: '示例正文' },
    })
    expect(made.status()).toBe(201)
    await handIn(page, id, { ...pending, tags: ['硬件'] })
    // Both carry a change that is not approved: the approved version is what is ranked.
    await publishThenChange(page, 'public-a', '公开的甲', 'waiting')
    await publishThenChange(page, 'public-b', '公开的乙', 'returned')
    await giveBack(`${HIDDEN}-returned-title`, '示例原因')
    seedPosts([
      { slug: 'public-c', title: '公开的丙', publishedAt: '2026-12-01T04:00:00Z' },
      { slug: `${HIDDEN}-draft`, title: `${HIDDEN}-draft-title`, status: 'draft' },
      {
        slug: `${HIDDEN}-gone`,
        title: `${HIDDEN}-gone-title`,
        status: 'unpublished',
        publishedAt: '2026-12-02T04:00:00Z',
      },
    ])
    for (const [slug, views, likes] of [
      ['public-a', 11, 2],
      ['public-b', 12, 3],
      ['public-c', 5, 1],
      [`${HIDDEN}-draft`, 7771, 73],
      [`${HIDDEN}-gone`, 8881, 83],
    ] as const) {
      setViews(slug, views)
      seedLikes(slug, likes)
    }

    for (const path of ['/ranking', '/?sort=hot']) {
      await page.goto(path)
      await expect(titleLinks(page), path).toHaveText(['公开的乙', '公开的甲', '公开的丙'])
      expect(await page.content(), path).not.toContain(HIDDEN)
    }
    await page.goto('/ranking')
    await expect(items(page).locator(':scope > span')).toHaveText(['1', '2', '3'])
  } finally {
    openWriting(false)
    clearWorkingCopies()
    removeWriter(writer)
  }
})

// ─── 链接可辨识：列表里的作者名与标签 ──────────────────────────────────────────

for (const scheme of SCHEMES) {
  test(`链接可辨识 / 列表里的作者名与标签 — ${scheme}`, async ({ page }) => {
    seedPosts([ONE])
    await page.emulateMedia({ colorScheme: scheme })
    await page.goto('/')
    await moveMouseAway(page)
    const colour = PALETTE[scheme]
    const item = items(page).first()
    const links = [
      [bylineOf(item), colour.fg2],
      [tagsOf(item), colour.muted],
    ] as const

    await expect(groundOf(tagsOf(item))).toHaveCSS('background-color', colour.surfaceWarm)
    for (const [link, text] of links) {
      await expect(link).toHaveCSS('text-decoration-line', 'none')
      await expect(link).toHaveCSS('color', text)
      await link.hover()
      await expect(link).toHaveCSS('text-decoration-line', 'underline')
      await expect(link).toHaveCSS('color', text)
      await moveMouseAway(page)
    }
    // From the title, Tab reaches the byline and then the tag.
    await titleLink(item).focus()
    for (const [link, text] of links) {
      await page.keyboard.press('Tab')
      await expect(link).toBeFocused()
      await expect(link).toHaveCSS('text-decoration-line', 'underline')
      await expect(link).toHaveCSS('color', text)
      await expect(link).toHaveCSS('outline-style', 'solid')
      await expect(link).toHaveCSS('outline-width', '2px')
      await expect(link).toHaveCSS('outline-color', colour.accent)
    }
  })
}

test('链接可辨识 / 文章页上的作者名不在例外内', async ({ page }) => {
  seedPosts([ONE])
  await page.goto('/posts/first/')
  await moveMouseAway(page)
  await expect(page.locator('article header').getByRole('link', { name: 'curry' })).toHaveCSS(
    'text-decoration-line',
    'underline',
  )
})

// ─── 列表接口跨站读取 ──────────────────────────────────────────────────────────

test('列表接口跨站读取 / curryxu.com 经站点域名可以读取', async ({ request }) => {
  const response = await request.get('/api/v1/posts?page_size=3', {
    headers: { Origin: 'https://curryxu.com' },
  })
  expect(response.status()).toBe(200)
  expect(response.headers()['access-control-allow-origin']).toBe('https://curryxu.com')
  expect(response.headers()['etag']).toBeTruthy()
})

// ─── 首页手机宽度与可访问性 ────────────────────────────────────────────────────

test('首页手机宽度与可访问性 / 320px 宽的长标题', async ({ page }) => {
  const long = 'a'.repeat(80)
  const markup = '<b>&amp; & </b> 标题'
  seedPosts([
    { slug: 'long', title: long, summary: long, publishedAt: '2026-12-27T04:00:00Z' },
    { slug: 'markup', title: markup, publishedAt: '2026-12-20T04:00:00Z' },
  ])
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/')

  await expect(titleLinks(page)).toHaveText([long, markup])
  expect(await hasNoHorizontalScroll(page)).toBe(true)
})

for (const scheme of SCHEMES) {
  test(`首页手机宽度与可访问性 / 无障碍检查：有文章 — ${scheme}`, async ({ page }) => {
    seedPosts(numbered(11))
    await page.emulateMedia({ colorScheme: scheme })
    await page.goto('/')
    await expect(items(page)).toHaveCount(10)
    expect(await seriousViolations(page)).toEqual([])
  })

  test(`首页手机宽度与可访问性 / 无障碍检查：没有文章 — ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme })
    await page.goto('/')
    await expect(page.getByText('还没有文章')).toBeVisible()
    expect(await seriousViolations(page)).toEqual([])
  })
}

// ─── 样图对齐：空状态、读取失败与翻页居中 ──────────────────────────────────────

/** Distance between the middle of the text (or controls) and the middle of the list card. */
async function offCentre(page: Page, target: Locator): Promise<number> {
  const inner = await target.evaluate((el) => {
    const range = document.createRange()
    range.selectNodeContents(el)
    const { left, right } = range.getBoundingClientRect()
    return (left + right) / 2
  })
  const card = await box(listCard(page))
  return Math.abs(inner - (card.x + card.width / 2))
}

for (const width of [375, 1280]) {
  test(`空状态与读取失败 / 没有文章时提示居中、次要色、上下留白 ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/')
    const message = listCard(page).getByText('还没有文章')

    await expect(message).toHaveCSS('color', PALETTE.light.fg2)
    expect(await offCentre(page, message)).toBeLessThanOrEqual(1)
    const [heading, text, card] = await Promise.all([
      box(sortNav(page)),
      box(message),
      box(listCard(page)),
    ])
    // Mockup: more room above than below; the card adds its own padding and border.
    expect(Math.round(text.y - (heading.y + heading.height))).toBe(24)
    expect(Math.round(card.y + card.height - (text.y + text.height))).toBe(12 + 16 + 1)
  })

  test(`首页分页 / 翻页一行居中 ${width}px`, async ({ page }) => {
    seedPosts(numbered(21))
    await page.setViewportSize({ width, height: 800 })
    for (const path of ['/', '/?page=2']) {
      await page.goto(path)
      const pager = page.getByRole('navigation', { name: '分页' })

      expect(await offCentre(page, pager), path).toBeLessThanOrEqual(1)
    }
  })
}

test('空状态与读取失败 / 读取失败的提示和「重试」居中', async ({ page }) => {
  // Stopping and restarting a container, with its health check, takes a while.
  test.setTimeout(120_000)
  compose(['stop', 'api'])
  try {
    for (const width of [375, 1280]) {
      await page.setViewportSize({ width, height: 800 })
      await page.goto('/')

      expect(await offCentre(page, listCard(page).getByText(UNREADABLE))).toBeLessThanOrEqual(1)
      expect(
        await offCentre(page, listCard(page).getByRole('link', { name: '重试' })),
      ).toBeLessThanOrEqual(1)
    }
  } finally {
    compose(['up', '-d', '--wait', 'api'])
  }
})
