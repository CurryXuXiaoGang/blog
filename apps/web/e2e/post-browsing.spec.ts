/**
 * e2e tests for browsing by tag and by month (taxonomy).
 *
 * Every test that inserts posts empties the tables afterwards: the other specs
 * assert against an empty database.
 */
import { test, expect, type Page } from '@playwright/test'
import { clearPosts, compose, seedPosts, type SeedPost } from './seed'
import { expectTapTarget } from './tap'

const UNREADABLE = '文章暂时读不出来，请稍后重试'
const SYMBOLS = ['机器学习', 'C#', 'A/B', '问&答', 'a+b', 'machine learning', '100%', '?x=y']

const heading = (page: Page) => page.getByRole('heading', { level: 1 })
const titles = (page: Page) => page.locator('main li h2')
const tagLinks = (page: Page) => page.locator('main li a')
const addressOf = (name: string) => `/tags?name=${encodeURIComponent(name)}`

function tagged(slug: string, title: string, day: number, tags: string[]): SeedPost {
  return { slug, title, tags, publishedAt: new Date(Date.UTC(2026, 10, day)).toISOString() }
}

/** Posts 1 to 11 with one tag, a day apart; post 11 is the newest. */
const eleven = () =>
  Array.from({ length: 11 }, (_, i) => tagged(`post-${i + 1}`, `文章 ${i + 1}`, i + 1, ['示例']))

test.afterEach(() => clearPosts())

test('单个标签的文章__带符号与中文的地址往返', async ({ page }) => {
  seedPosts(SYMBOLS.map((name, i) => tagged(`post-${i + 1}`, `文章 ${i + 1}`, i + 1, [name])))
  for (const [i, name] of SYMBOLS.entries()) {
    await page.goto('/tags')
    await page.getByRole('link', { name: `${name} 1 篇`, exact: true }).click()
    await expect(heading(page)).toHaveText(`标签：${name}`)

    for (const address of [page.url(), addressOf(name)]) {
      const response = await page.goto(address)
      expect(response?.status(), address).toBe(200)
      await expect(heading(page)).toHaveText(`标签：${name}`)
      await expect(titles(page)).toHaveText([`文章 ${i + 1}`])
    }
  }
})

test('单个标签的文章__中文与大小写全半角', async ({ page }) => {
  seedPosts([tagged('a', '甲', 1, ['机器学习']), tagged('b', '乙', 2, ['FastAPI'])])
  for (const [name, spelling, title] of [
    ['机器学习', '机器学习', '甲'],
    ['ｆａｓｔ api', 'FastAPI', '乙'],
  ] as const) {
    const response = await page.goto(addressOf(name))
    expect(response?.status(), name).toBe(200)
    await expect(heading(page)).toHaveText(`标签：${spelling}`)
    await expect(page).toHaveTitle(`标签：${spelling} · curryxu`)
    await expect(titles(page)).toHaveText([title])
  }
  await page.getByRole('link', { name: '全部标签' }).click()
  await expect(page).toHaveURL('/tags')
  await expect(page).toHaveTitle('标签 · curryxu')
})

test('全部标签页__只统计已发布', async ({ page }) => {
  seedPosts([
    tagged('a', '甲', 1, ['示例', 'FastAPI']),
    tagged('b', '乙', 2, ['示例']),
    { ...tagged('c', '丙', 3, ['秘密']), status: 'draft' },
    { ...tagged('d', '丁', 4, ['秘密']), status: 'unpublished' },
  ])
  const response = await page.goto('/tags')

  expect(response?.status()).toBe(200)
  await expect(heading(page)).toHaveText('标签')
  await expect(tagLinks(page)).toHaveText(['示例 2 篇', 'FastAPI 1 篇'])
  await expect(page.locator('body')).not.toContainText('秘密')
})

test('全部标签页__没有标签', async ({ page }) => {
  seedPosts([tagged('a', '甲', 1, [])])
  const response = await page.goto('/tags')

  expect(response?.status()).toBe(200)
  await expect(page.getByText('还没有标签')).toBeVisible()
  await page.locator('main').getByRole('link', { name: '回到博客首页' }).click()
  await expect(page).toHaveURL('/')
})

test('单个标签的文章__不存在或只在草稿里', async ({ page }) => {
  seedPosts([
    tagged('a', '甲', 1, ['示例']),
    { ...tagged('b', '乙', 2, ['秘密']), status: 'draft' },
  ])
  for (const address of ['/tags?name=nope', addressOf('秘密'), '/tags?name=', '/tags?name=%00']) {
    const response = await page.goto(address)
    expect(response?.status(), address).toBe(404)
    await expect(heading(page)).toHaveText('页面不存在')
  }
})

test('浏览页的分页与读取失败__第二页与页码不对', async ({ page, request }) => {
  seedPosts(eleven())
  await page.goto(addressOf('示例'))
  await expect(titles(page)).toHaveCount(10)
  await page.getByRole('link', { name: '下一页' }).click()

  await expect(page).toHaveURL(`${addressOf('示例')}&page=2`)
  await expect(titles(page)).toHaveText(['文章 1'])
  await expect(page.getByRole('link', { name: '上一页' })).toBeVisible()
  await expect(page.getByRole('link', { name: '下一页' })).toHaveCount(0)
  for (const value of ['3', '0', 'abc']) {
    const address = `${addressOf('示例')}&page=${value}`
    expect.soft((await request.get(address)).status(), value).toBe(404)
  }
})

test('浏览页的分页与读取失败__接口不可用', async ({ page }) => {
  // Stopping and restarting a container, with its health check, takes a while.
  test.setTimeout(120_000)
  compose(['stop', 'api'])
  try {
    for (const address of ['/tags', addressOf('示例'), '/archive', '/archive?month=2026-12']) {
      const response = await page.goto(address)
      expect(response?.status(), address).toBe(200)
      await expect(page.getByText(UNREADABLE)).toBeVisible()
      await expect(page.getByRole('link', { name: '重试' })).toHaveAttribute('href', address)
    }
  } finally {
    compose(['up', '-d', '--wait', 'api'])
  }
})

test('浏览页的语言与标题__收录', async ({ request }) => {
  seedPosts([tagged('a', '甲', 1, ['示例'])])
  for (const address of ['/tags', addressOf('示例'), '/archive']) {
    const response = await request.get(address)
    expect(response.status(), address).toBe(200)
    expect(await response.text(), address).not.toContain('noindex')
  }
})

test.describe('浏览页的语言与标题__英文界面', () => {
  test.use({ locale: 'en-US' })

  test('界面文字与浏览器标签是英文，标签与标题保持中文', async ({ page }) => {
    seedPosts([tagged('a', '甲', 1, ['示例'])])
    await page.goto('/tags')
    await expect(heading(page)).toHaveText('Tags')
    await expect(page).toHaveTitle('Tags · curryxu')
    await expect(tagLinks(page)).toHaveText(['示例 1 post'])

    await page.goto(addressOf('示例'))
    await expect(heading(page)).toHaveText('Tag: 示例')
    await expect(page).toHaveTitle('Tag: 示例 · curryxu')
    await expect(page.getByRole('link', { name: 'All tags' })).toBeVisible()
    await expect(titles(page)).toHaveText(['甲'])
  })
})

test.describe('浏览页的手机宽度与可访问性__长标签与点击范围', () => {
  test.use({ viewport: { width: 320, height: 640 } })

  test('30 个字符的标签换行，一个字的标签也够大', async ({ page }) => {
    const long = 'a'.repeat(30)
    seedPosts([tagged('a', '甲', 1, [long, '云'])])
    for (const address of ['/tags', addressOf(long), addressOf('云')]) {
      await page.goto(address)
      for (const size of ['16px', '32px']) {
        await page.evaluate((value) => (document.documentElement.style.fontSize = value), size)
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        )
        expect(overflow, `${address} at ${size}`).toBeLessThanOrEqual(0)
      }
    }
    await page.goto('/tags')
    for (const link of await tagLinks(page).all()) {
      const box = (await link.boundingBox())!
      expect(box.width).toBeGreaterThanOrEqual(44)
      expect(box.height).toBeGreaterThanOrEqual(44)
    }
    await page.goto(addressOf('云'))
    const back = (await page.getByRole('link', { name: '全部标签' }).boundingBox())!
    expect(Math.min(back.width, back.height)).toBeGreaterThanOrEqual(44)
  })
})

// ─── 归档 ──────────────────────────────────────────────────────────────────────

const monthRows = (page: Page) => page.locator('main li').filter({ hasText: / (篇|posts?)$/ })
const archived = (page: Page) => page.locator('main li h3')

function dated(slug: string, title: string, publishedAt: string): SeedPost {
  return { slug, title, publishedAt }
}

test('按月归档页__按上海时区分月', async ({ page }) => {
  seedPosts([{ ...dated('a', '甲', '2026-11-30T17:00:00Z'), updatedAt: '2027-01-15T04:00:00Z' }])
  const response = await page.goto('/archive')

  expect(response?.status()).toBe(200)
  await expect(heading(page)).toHaveText('归档')
  await expect(page).toHaveTitle('归档 · curryxu')
  await expect(monthRows(page)).toHaveText(['2026 年 12 月 1 篇'])
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('2026 年 12 月')
  await expect(page.locator('main li time')).toHaveText('2026-12-01')
  await expect(page.locator('main')).not.toContainText(/2026 年 11 月|2027 年 1 月/)
})

test('按月归档页__只有一篇时', async ({ page }) => {
  seedPosts([dated('a', '甲', '2026-12-12T04:00:00Z')])
  await page.goto('/archive')

  await expect(monthRows(page)).toHaveText(['2026 年 12 月 1 篇'])
  await expect(archived(page)).toHaveText(['甲'])
  await expect(page.getByText('甲的摘要')).toBeVisible()
  await expect(page.locator('main li time')).toHaveText('2026-12-12')
})

test('按月归档页__默认最新月份，点月份换过去', async ({ page }) => {
  seedPosts([
    dated('a', '甲', '2026-11-12T04:00:00Z'),
    dated('b', '乙', '2026-12-12T04:00:00Z'),
    { slug: 'c', title: '丙', status: 'draft' },
  ])
  await page.goto('/archive')

  await expect(monthRows(page)).toHaveText(['2026 年 12 月 1 篇', '2026 年 11 月 1 篇'])
  await expect(archived(page)).toHaveText(['乙'])
  await expect(page.locator('main [aria-current="page"]')).toHaveText('2026 年 12 月')

  await page.getByRole('link', { name: '2026 年 11 月' }).click()

  await expect(page).toHaveURL('/archive?month=2026-11')
  await expect(archived(page)).toHaveText(['甲'])
  await expect(page.locator('main [aria-current="page"]')).toHaveText('2026 年 11 月')
})

test('按月归档页__不存在的月份', async ({ page }) => {
  seedPosts([dated('a', '甲', '2026-12-12T04:00:00Z')])
  for (const month of ['2000-01', '2026-13', 'abc']) {
    const response = await page.goto(`/archive?month=${month}`)
    expect(response?.status(), month).toBe(404)
    await expect(heading(page)).toHaveText('页面不存在')
  }
})

test('按月归档页__没有文章', async ({ page }) => {
  seedPosts([{ slug: 'a', title: '草稿', status: 'draft' }])
  const response = await page.goto('/archive')

  expect(response?.status()).toBe(200)
  await expect(heading(page)).toHaveText('归档')
  await expect(page.getByText('还没有文章')).toBeVisible()
  await page.locator('main').getByRole('link', { name: '回到博客首页' }).click()
  await expect(page).toHaveURL('/')
})

test('浏览页的分页与读取失败__归档第二页', async ({ page, request }) => {
  seedPosts(eleven())
  await page.goto('/archive')
  await expect(archived(page)).toHaveCount(10)
  await page.getByRole('link', { name: '下一页' }).click()

  await expect(page).toHaveURL('/archive?month=2026-11&page=2')
  await expect(archived(page)).toHaveText(['文章 1'])
  for (const value of ['3', '0', 'abc']) {
    const address = `/archive?month=2026-11&page=${value}`
    expect.soft((await request.get(address)).status(), value).toBe(404)
  }
})

test.describe('浏览页的语言与标题__归档英文界面', () => {
  test.use({ locale: 'en-US' })

  test('界面文字与月份名是英文，标题保持中文', async ({ page }) => {
    seedPosts([dated('a', '甲', '2026-12-12T04:00:00Z')])
    await page.goto('/archive')

    await expect(heading(page)).toHaveText('Archive')
    await expect(page).toHaveTitle('Archive · curryxu')
    await expect(monthRows(page)).toHaveText(['December 2026 1 post'])
    await expect(page.getByRole('heading', { level: 2 })).toHaveText('December 2026')
    await expect(archived(page)).toHaveText(['甲'])
  })
})

test('按月归档页__版式：宽屏月份在右，窄屏月份在上', async ({ page }) => {
  seedPosts([dated('a', '甲', '2026-12-12T04:00:00Z')])
  const boxes = async () => {
    await page.goto('/archive')
    const months = (await page.getByRole('link', { name: '2026 年 12 月' }).boundingBox())!
    const list = (await page.getByRole('heading', { level: 2 }).boundingBox())!
    return { months, list }
  }

  await page.setViewportSize({ width: 1280, height: 800 })
  const wide = await boxes()
  expect(wide.months.x).toBeGreaterThanOrEqual(wide.list.x + wide.list.width)

  await page.setViewportSize({ width: 375, height: 800 })
  const narrow = await boxes()
  expect(narrow.months.y + narrow.months.height).toBeLessThanOrEqual(narrow.list.y)
})

// ─── 首页入口 ──────────────────────────────────────────────────────────────────

/** Pixels the page can be scrolled sideways, at the default root size and twice that. */
async function expectNoSidewaysScroll(page: Page, address: string): Promise<void> {
  for (const size of ['16px', '32px']) {
    await page.evaluate((value) => (document.documentElement.style.fontSize = value), size)
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )
    expect(overflow, `${address} at ${size}`).toBeLessThanOrEqual(0)
  }
}

test.describe('首页入口__320px', () => {
  test.use({ viewport: { width: 320, height: 640 } })

  test('首页入口__从首页进入', async ({ page }) => {
    seedPosts([dated('a', '甲', '2026-12-12T04:00:00Z')])
    for (const [name, address] of [
      ['标签', '/tags'],
      ['归档', '/archive'],
    ] as const) {
      await page.goto('/')
      const link = page.locator('main').getByRole('link', { name, exact: true })
      await expectTapTarget(page, link)
      await expectNoSidewaysScroll(page, '/')

      await link.click()
      await expect(page).toHaveURL(address)
      await expect(heading(page)).toHaveText(name)
      await expectNoSidewaysScroll(page, address)
    }
    await expectTapTarget(page, page.getByRole('link', { name: '2026 年 12 月' }))
  })
})

test('首页入口__导航不变', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  const nav = page.getByRole('navigation', { name: '主导航' })
  await expect(nav.getByRole('listitem').locator(':scope > a, :scope > button')).toHaveText([
    '博客',
    '我的秘书',
    '每日 AI 新闻',
    '下载',
    '登录',
  ])

  await page.setViewportSize({ width: 375, height: 720 })
  await page.getByRole('banner').getByRole('button', { name: '菜单' }).click()
  // The last one is the download menu's only item.
  await expect(nav.getByRole('link')).toHaveText([
    '博客',
    '我的秘书',
    '每日 AI 新闻',
    '登录',
    '我的秘书',
  ])
})
