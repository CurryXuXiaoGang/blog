/**
 * e2e tests for browsing by tag and by month (taxonomy).
 *
 * Every test that inserts posts empties the tables afterwards: the other specs
 * assert against an empty database.
 */
import AxeBuilder from '@axe-core/playwright'
import { test, expect, type Locator, type Page } from '@playwright/test'
import { signIn } from './auth'
import { expectSamePage } from './same-page'
import {
  clearPosts,
  clearWorkingCopies,
  compose,
  seedLikes,
  seedPosts,
  type SeedPost,
} from './seed'
import { expectTapTarget } from './tap'

const UNREADABLE = '文章暂时读不出来，请稍后重试'
const SYMBOLS = ['机器学习', 'C#', 'A/B', '问&答', 'a+b', 'machine learning', '100%', '?x=y']

const heading = (page: Page) => page.getByRole('heading', { level: 1 })
const titles = (page: Page) => page.locator('main li h2')
const tagLinks = (page: Page) => page.locator('main li a')
const addressOf = (name: string) => `/tags?name=${encodeURIComponent(name)}`

const categoryNav = (page: Page) => page.getByRole('navigation', { name: '分类' })
const categoryLinks = (page: Page) => categoryNav(page).getByRole('link')
const currentCategory = (page: Page) => categoryNav(page).locator('[aria-current="page"]')
const listCard = (page: Page) => page.locator('main section')
const categoryTitles = (page: Page) => page.locator('main li h3')
const sortTabs = (page: Page) =>
  listCard(page).getByRole('navigation', { name: '排序' }).getByRole('link')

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
    for (const address of [
      '/tags',
      addressOf('示例'),
      addressOf('AI'),
      '/archive',
      '/archive?month=2026-12',
    ]) {
      const response = await page.goto(address)
      expect(response?.status(), address).toBe(200)
      await expect(page.getByText(UNREADABLE)).toBeVisible()
      await expect(page.getByRole('link', { name: '重试' })).toHaveAttribute('href', address)
    }
    // taxonomy / 分类页__读取失败: the categories stay, and no address is named.
    await page.goto(addressOf('AI'))
    await expect(categoryLinks(page)).toHaveCount(12)
    await expect(currentCategory(page)).toHaveText('AI')
    await expect(page.locator('link[rel="canonical"]')).toHaveCount(0)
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
    const inPost = page.locator('article header').getByRole('link', { name: long, exact: true })
    for (const [address, shown] of [
      ['/tags', page.getByRole('link', { name: `${long} 1 篇`, exact: true })],
      [addressOf(long), heading(page).filter({ hasText: `标签：${long}` })],
      [addressOf('云'), heading(page).filter({ hasText: '标签：云' })],
      ['/posts/a/', inPost],
    ] as const) {
      await page.goto(address)
      // An error page has nothing to scroll either.
      await expect(shown, address).toBeVisible()
      await expectNoSidewaysScroll(page, address)
      // The root is still at twice its size. The page for 云 does not show the long tag.
      if (address !== addressOf('云')) await expectWrappedWhole(shown, long, address)
    }
    await page.goto('/posts/a/')
    const short = page.locator('article header').getByRole('link', { name: '云', exact: true })
    const tag = (await short.boundingBox())!
    expect(tag.width).toBeGreaterThanOrEqual(44)
    expect(tag.height).toBeGreaterThanOrEqual(44)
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

/** `text`, somewhere inside `shown`, takes more than one line and none of it is cut off. */
async function expectWrappedWhole(shown: Locator, text: string, where: string): Promise<void> {
  const seen = await shown.evaluate((root, wanted) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    let node = walker.nextNode()
    while (node && !node.textContent!.includes(wanted)) node = walker.nextNode()
    if (!node) return null
    const range = document.createRange()
    range.selectNodeContents(node)
    const lines = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)))
    // An inline element has no width of its own to overflow.
    let holder = node.parentElement!
    while (getComputedStyle(holder).display === 'inline') holder = holder.parentElement!
    return {
      lines: lines.size,
      overflow: holder.scrollWidth - holder.clientWidth,
      textOverflow: getComputedStyle(holder).textOverflow,
    }
  }, text)
  expect(seen, where).not.toBeNull()
  expect(seen!.lines, where).toBeGreaterThan(1)
  expect(seen!.overflow, where).toBeLessThanOrEqual(0)
  expect(seen!.textOverflow, where).not.toBe('ellipsis')
}

test.describe('首页入口__320px', () => {
  test.use({ viewport: { width: 320, height: 640 } })

  test('首页入口__从首页进入', async ({ page }) => {
    seedPosts([dated('a', '甲', '2026-12-12T04:00:00Z')])
    for (const [name, address, title] of [
      ['全部标签', '/tags', '标签'],
      ['归档', '/archive', '归档'],
    ] as const) {
      await page.goto('/')
      const link = page.locator('main').getByRole('link', { name, exact: true })
      await expectTapTarget(page, link)
      await expectNoSidewaysScroll(page, '/')

      await link.click()
      await expect(page).toHaveURL(address)
      await expect(heading(page)).toHaveText(title)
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

// ─── 浅色与深色下的无障碍检查 ──────────────────────────────────────────────────

async function seriousViolations(page: Page): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page }).analyze()
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => v.id)
}

for (const scheme of ['light', 'dark'] as const) {
  test(`浏览页的手机宽度与可访问性__无障碍检查：有数据 — ${scheme}`, async ({ page }) => {
    seedPosts(eleven())
    await page.emulateMedia({ colorScheme: scheme })
    for (const address of ['/tags', addressOf('示例'), '/archive']) {
      await page.goto(address)
      await expect(page.locator('main li').first()).toBeVisible()
      expect(await seriousViolations(page), address).toEqual([])
    }
  })

  test(`浏览页的手机宽度与可访问性__无障碍检查：空数据 — ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme })
    for (const [address, message] of [
      ['/tags', '还没有标签'],
      ['/archive', '还没有文章'],
    ] as const) {
      await page.goto(address)
      await expect(page.getByText(message)).toBeVisible()
      expect(await seriousViolations(page), address).toEqual([])
    }
  })
}

// ─── 从编辑页写标签到读者按标签浏览 ────────────────────────────────────────────

const textbox = (page: Page, name: string) => page.getByRole('textbox', { name, exact: true })
const button = (page: Page, name: string) =>
  page.locator('main').getByRole('button', { name, exact: true })
const dialog = (page: Page) => page.getByRole('dialog')
const answer = (page: Page, name: string) => dialog(page).getByRole('button', { name, exact: true })
const headerTag = (page: Page, name: string) =>
  page.locator('article header').getByRole('link', { name, exact: true })

async function writePost(page: Page, title: string, slug: string): Promise<void> {
  await page.goto('/write/edit')
  await textbox(page, '标题').fill(title)
  await textbox(page, '摘要').fill('示例：一两句话说明这篇讲什么。')
  await textbox(page, '地址').fill(slug)
  await textbox(page, '正文（Markdown）').fill('示例正文。')
}

async function publish(page: Page): Promise<void> {
  await button(page, '保存草稿').click()
  await expect(page.locator('main').getByRole('status')).toContainText('已保存')
  await button(page, '发布').click()
  await answer(page, '发布').click()
  await expect(heading(page)).toHaveText('修改已发布的文章')
  await expect(dialog(page)).toHaveCount(0)
}

test.describe('编辑标签到浏览', () => {
  test.beforeEach(async ({ context }) => {
    clearWorkingCopies()
    await signIn(context, 'author')
  })

  test.afterEach(() => clearWorkingCopies())

  test.describe('手机', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

    test('文章页的标签__加标签、发布、点标签、归档', async ({ page }) => {
      await writePost(page, '示例：第一篇', 'sample-tags-1')
      await textbox(page, '标签').fill('示例')
      await textbox(page, '标签').press('Enter')
      await textbox(page, '标签').fill('FastAPI')
      await button(page, '添加').tap()
      for (const name of ['示例', 'FastAPI']) {
        await expect(button(page, `删除标签 ${name}`)).toBeVisible()
      }
      await publish(page)

      await page.goto('/posts/sample-tags-1/')
      await expect(headerTag(page, 'FastAPI')).toBeVisible()
      await headerTag(page, '示例').tap()
      await expect(page).toHaveURL(addressOf('示例'))
      await expect(heading(page)).toHaveText('标签：示例')
      await expect(titles(page)).toHaveText(['示例：第一篇'])

      await page.goto('/')
      await page.locator('main').getByRole('link', { name: '归档', exact: true }).tap()
      await expect(page).toHaveURL('/archive')
      await expect(archived(page)).toHaveText(['示例：第一篇'])
    })
  })

  test.describe('320px', () => {
    test.use({ viewport: { width: 320, height: 640 } })

    test('标签的限制__长标签换行', async ({ page }) => {
      const long = 'a'.repeat(30)
      await page.goto('/write/edit')
      await textbox(page, '标签').fill(long)
      await textbox(page, '标签').press('Enter')
      const added = button(page, `删除标签 ${long}`)
      await expect(added).toBeVisible()

      await expectNoSidewaysScroll(page, '/write/edit')
      // The root is still at twice its size.
      await expectWrappedWhole(added, long, '/write/edit')
      const box = (await added.boundingBox())!
      expect(box.x + box.width).toBeLessThanOrEqual(320)
    })
  })

  test.describe('宽屏', () => {
    test.use({ viewport: { width: 1280, height: 800 } })

    test('编辑标签__打着字直接点「更新」，一次点击就出确认框', async ({ page }) => {
      await writePost(page, '示例：第二篇', 'sample-tags-2')
      await publish(page)
      await page.reload()
      await expect(textbox(page, '标签')).toBeEditable()
      await expect(button(page, '更新')).toBeDisabled()

      await textbox(page, '标签').fill('示例')
      await button(page, '更新').click()

      await expect(dialog(page)).toContainText('更新给读者看？')
      await answer(page, '更新').click()
      await expect(dialog(page)).toHaveCount(0)
      await expect(page.locator('main')).toContainText('已更新，读者现在看到的是新内容。')
      await page.goto('/posts/sample-tags-2/')
      await expect(headerTag(page, '示例')).toBeVisible()
    })
  })
})

// ─── 分类页与分类导航 ──────────────────────────────────────────────────────────

test('分类导航__点分类再后退', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  seedPosts([tagged('a', '甲', 1, ['硬件'])])
  await page.goto('/')
  await categoryNav(page).getByRole('link', { name: '硬件', exact: true }).click()

  await expect(page).toHaveURL(addressOf('硬件'))
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('硬件')
  await expect(currentCategory(page)).toHaveText(['硬件'])
  await page.goBack()
  await expect(page).toHaveURL('/')
  await expect(currentCategory(page)).toHaveText(['综合'])
})

for (const [scheme, fg] of [
  ['light', 'rgb(15, 16, 17)'],
  ['dark', 'rgb(247, 248, 248)'],
] as const) {
  test(`分类导航__悬停时出现下划线，文字变正文色 — ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme })
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/')
    for (const name of ['综合', 'AI', '全部标签']) {
      const link = categoryNav(page).getByRole('link', { name, exact: true })
      await expect(link).toHaveCSS('text-decoration-line', 'none')
      await link.hover()
      await expect(link).toHaveCSS('text-decoration-line', 'underline')
      await expect(link).toHaveCSS('color', fg)
    }
  })
}

for (const width of [1280, 1024]) {
  test(`分类导航__英文界面：${width}px 宽时每项一行，不超出左栏`, async ({ page, context }) => {
    await context.addCookies([{ name: 'blog_lang', value: 'en', url: 'http://localhost:3100' }])
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/')
    const nav = page.getByRole('navigation', { name: 'Categories' })
    const card = (await nav.boundingBox())!
    const links = await nav.getByRole('link').all()
    expect(links).toHaveLength(13)
    for (const link of links) {
      const box = (await link.boundingBox())!
      const name = await link.innerText()
      expect.soft(box.x + box.width, name).toBeLessThanOrEqual(card.x + card.width)
      // One line of text leaves the link at its smallest height.
      expect.soft(box.height, name).toBeLessThanOrEqual(45)
      expect.soft(await link.evaluate((el) => el.scrollWidth <= el.clientWidth), name).toBe(true)
    }
  })
}

test.describe('分类导航__手机', () => {
  test.use({ viewport: { width: 320, height: 640 } })

  for (const name of ['商业', '生活']) {
    test(`分类导航__手机上当前项看得见：${name}`, async ({ page }) => {
      seedPosts([tagged('a', '甲', 1, [name])])
      await page.goto(addressOf(name))

      await expect(currentCategory(page)).toHaveText(name)
      await expect(currentCategory(page)).toBeInViewport({ ratio: 1 })
      const links = await categoryLinks(page).all()
      expect(links).toHaveLength(13)
      for (const link of links) {
        const box = (await link.boundingBox())!
        expect(box.width).toBeGreaterThanOrEqual(44)
        expect(box.height).toBeGreaterThanOrEqual(44)
      }
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      )
      expect(overflow).toBeLessThanOrEqual(0)

      await links[0]!.focus()
      for (const link of links) {
        await expect(link).toBeFocused()
        await expect(link).toBeInViewport({ ratio: 1 })
        await page.keyboard.press('Tab')
      }
    })
  }

  test('分类导航__手机上当前项看得见：换成英文后仍看得见', async ({ page }) => {
    await page.goto(addressOf('商业'))
    await expect(currentCategory(page)).toBeInViewport({ ratio: 1 })
    await page.waitForLoadState('networkidle')
    await page.getByRole('button', { name: 'English', exact: true }).click()

    const current = page
      .getByRole('navigation', { name: 'Categories' })
      .locator('[aria-current="page"]')
    await expect(current).toHaveText('Business')
    await expect(current).toBeInViewport({ ratio: 1 })
  })
})

test('分类页__没有文章的分类', async ({ page, request }) => {
  seedPosts([{ ...tagged('a', '硬件草稿', 1, ['硬件']), status: 'draft' }])
  const response = await page.goto(addressOf('硬件'))

  expect(response?.status()).toBe(200)
  await expect(listCard(page).getByText('还没有文章')).toBeVisible()
  await expect(categoryLinks(page)).toHaveCount(13)
  await expect(page.locator('body')).not.toContainText('硬件草稿')
  expect((await request.get(`${addressOf('硬件')}&page=2`)).status()).toBe(404)
})

// Why two categories: a draft and a taken-down article are kept out separately (design D18).
test('分类页__没有文章的分类：草稿与下线的文章整页都不漏', async ({ page, request, baseURL }) => {
  const hidden = (slug: string, tag: string): SeedPost => ({
    ...tagged(slug, `${slug}-title`, 1, [tag]),
    summary: `${slug}-summary`,
    body: `${slug}-body`,
  })
  seedPosts([
    { ...hidden('hidden-draft', '硬件'), status: 'draft' },
    { ...hidden('hidden-gone', '职场'), status: 'unpublished' },
  ])
  const addresses = [addressOf('硬件'), addressOf('职场'), '/']
  const seen: string[] = []
  for (const address of addresses) {
    const response = await request.get(address)
    expect(response.status(), address).toBe(200)
    const html = await response.text()
    expect.soft(html, address).not.toMatch(/hidden-(draft|gone)/)
    seen.push(html)
  }
  for (const name of ['硬件', '职场']) {
    await page.goto(addressOf(name))
    await expect(listCard(page).getByText('还没有文章')).toBeVisible()
    await expect(page).toHaveTitle(`${name} · curryxu`)
    await expect(page.locator('meta[name="description"]')).toHaveAttribute(
      'content',
      '按标签浏览博客文章。',
    )
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      `${baseURL}${addressOf(name)}`,
    )
  }

  // And each is, word for word, the page of a database that never had them.
  clearPosts()
  for (const [i, address] of addresses.entries()) {
    expectSamePage(seen[i]!, await (await request.get(address)).text())
  }
})

test('分类导航__英文界面：文章页上的标签仍是中文', async ({ browser }) => {
  seedPosts([tagged('a', '甲', 1, ['软件'])])
  const context = await browser.newContext({ locale: 'en-US' })
  const page = await context.newPage()
  await page.goto('/posts/a/')

  await expect(page.getByRole('link', { name: 'Blog', exact: true }).first()).toBeVisible()
  await expect(
    page.locator('article header').getByRole('link', { name: '软件', exact: true }),
  ).toBeVisible()
  await context.close()
})

test('分类页__第二页', async ({ page, baseURL }) => {
  seedPosts(eleven().map((post) => ({ ...post, tags: ['AI'] })))
  await page.goto(addressOf('AI'))
  await expect(categoryTitles(page)).toHaveCount(10)
  await page.getByRole('link', { name: '下一页' }).click()

  await expect(page).toHaveURL('/tags?name=AI&page=2')
  await expect(categoryTitles(page)).toHaveText(['文章 1'])
  await expect(currentCategory(page)).toHaveText('AI')
  await expect(categoryLinks(page)).toHaveCount(13)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    'href',
    `${baseURL}/tags?name=AI&page=2`,
  )
})

test('最新与最热页签__在分类里看最热', async ({ page, baseURL }) => {
  // The older a post, the more liked it is: the most liked order is the latest one reversed.
  seedPosts(eleven().map((post) => ({ ...post, tags: ['AI'] })))
  for (let n = 1; n <= 11; n++) seedLikes(`post-${n}`, 12 - n)
  await page.goto(addressOf('AI'))
  await expect(sortTabs(page)).toHaveText(['最新', '最热', '喜欢'])
  await expect(categoryTitles(page).first()).toHaveText('文章 11')

  await sortTabs(page).nth(1).click()
  await expect(page).toHaveURL('/tags?name=AI&sort=hot')
  await expect(page).toHaveTitle('AI · 最热 · curryxu')
  await expect(sortTabs(page).nth(1)).toHaveAttribute('aria-current', 'page')
  await expect(sortTabs(page).nth(0)).not.toHaveAttribute('aria-current')
  await expect(currentCategory(page)).toHaveText('AI')
  await expect(categoryTitles(page).first()).toHaveText('文章 1')
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    'href',
    `${baseURL}/tags?name=AI&sort=hot`,
  )

  await page.getByRole('link', { name: '下一页' }).click()
  await expect(page).toHaveURL('/tags?name=AI&sort=hot&page=2')
  await expect(categoryTitles(page)).toHaveText(['文章 11'])

  await page.goBack()
  await page.goBack()
  await expect(page).toHaveURL(addressOf('AI'))
  await expect(sortTabs(page).nth(0)).toHaveAttribute('aria-current', 'page')
  await expect(categoryTitles(page).first()).toHaveText('文章 11')
})

test('最新与最热页签__没有文章的分类', async ({ page }) => {
  for (const address of [addressOf('硬件'), `${addressOf('硬件')}&sort=hot`]) {
    const response = await page.goto(address)
    expect(response?.status(), address).toBe(200)
    await expect(sortTabs(page)).toHaveText(['最新', '最热', '喜欢'])
    await expect(listCard(page).getByText('还没有文章')).toBeVisible()
  }
})

test('浏览页的语言与标题__分类的标题随语言', async ({ page }) => {
  seedPosts([tagged('a', '甲', 1, ['软件'])])
  await page.goto(addressOf('软件'))
  await expect(page).toHaveTitle('软件 · curryxu')
  await page.waitForLoadState('networkidle')

  await page.getByRole('button', { name: 'English', exact: true }).click()
  await expect(page).toHaveTitle('Software · curryxu')
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('Software')
  await page.getByRole('button', { name: '中文', exact: true }).click()
  await expect(page).toHaveTitle('软件 · curryxu')
})

test.describe('分类导航__没有脚本', () => {
  test.use({ javaScriptEnabled: false })

  test('分类导航__没有脚本时同样可用', async ({ page }) => {
    seedPosts([tagged('a', '甲', 1, ['硬件'])])
    await page.goto('/')
    await categoryNav(page).getByRole('link', { name: '硬件', exact: true }).click()

    await expect(page).toHaveURL(addressOf('硬件'))
    await expect(page.getByRole('heading', { level: 2 })).toHaveText('硬件')
    await expect(currentCategory(page)).toHaveText('硬件')
    await expect(categoryTitles(page)).toHaveText(['甲'])
  })
})

for (const scheme of ['light', 'dark'] as const) {
  for (const width of [320, 1280]) {
    test(`分类页__无障碍检查 — ${scheme} ${width}px`, async ({ page }) => {
      seedPosts([tagged('a', '甲', 1, ['AI'])])
      await page.setViewportSize({ width, height: 800 })
      await page.emulateMedia({ colorScheme: scheme })
      for (const [name, shown] of [
        ['AI', '甲的摘要'],
        ['硬件', '还没有文章'],
      ] as const) {
        await page.goto(addressOf(name))
        await expect(listCard(page).getByText(shown)).toBeVisible()
        expect(await seriousViolations(page), name).toEqual([])
      }
    })
  }
}

// ─── 与登录无关、版面不跳 ──────────────────────────────────────────────────────

test('分类页__带不带登录 Cookie 一样', async ({ context, request }) => {
  seedPosts([tagged('a', '甲', 1, ['AI'])])
  await signIn(context, 'author')
  // Guards the comparison: context.request sends the context's cookies.
  expect((await context.cookies()).map((cookie) => cookie.name)).toContain('cx_access')

  for (const address of ['/', addressOf('AI'), addressOf('硬件')]) {
    const anonymous = await request.get(address)
    const signedIn = await context.request.get(address)
    expect(anonymous.status(), address).toBe(200)
    expect(signedIn.status(), address).toBe(200)
    expectSamePage(await signedIn.text(), await anonymous.text())
    expect(anonymous.headers()['set-cookie'], address).toBeUndefined()
    expect(signedIn.headers()['set-cookie'], address).toBeUndefined()
  }
})

/** Where the three parts of a listing are, and how far the page is scrolled. */
const layoutOf = (page: Page) =>
  page.evaluate(() => ({
    scrollY: window.scrollY,
    boxes: ['main h1', 'main nav', 'main section'].map((selector) => {
      const element = document.querySelector(selector)!
      const measured = selector === 'main h1' ? element.parentElement! : element
      const { x, y, width, height } = measured.getBoundingClientRect()
      return { x, y, width, height }
    }),
  }))

/** React puts its props on a node it has hydrated; looking for them changes no layout. */
const hydrated = (page: Page) =>
  page.evaluate(() =>
    Object.keys(document.querySelector('main nav ul')!).some((key) =>
      key.startsWith('__reactProps'),
    ),
  )

for (const width of [390, 1280]) {
  for (const [name, address] of [
    ['首页', '/'],
    ['商业', addressOf('商业')],
  ] as const) {
    test(`分类导航__版面不跳：${name} ${width}px`, async ({ page }) => {
      seedPosts(eleven().map((post) => ({ ...post, tags: ['商业'] })))
      await page.setViewportSize({ width, height: 640 })
      await page.addInitScript(() => {
        const seen = window as unknown as { shifted: number }
        seen.shifted = 0
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            seen.shifted += (entry as unknown as { value: number }).value
          }
        }).observe({ type: 'layout-shift', buffered: true })
      })
      let release = () => {}
      const held = new Promise<void>((resolve) => (release = resolve))
      await page.route('**/_next/static/**', async (route) => {
        if (route.request().resourceType() === 'script') await held
        await route.continue()
      })

      // A slow network: the page is there and usable before any script has arrived.
      await page.goto(address, { waitUntil: 'commit' })
      await expect(categoryTitles(page)).toHaveCount(10)
      const links = await categoryLinks(page).all()
      expect(links).toHaveLength(13)
      for (const link of links) {
        await expect(link).toBeVisible()
        await link.click({ trial: true })
      }
      // Back to the start of the row, and a little way down the page.
      await page.evaluate(() => {
        document.querySelector('main nav ul')!.scrollLeft = 0
        window.scrollTo(0, 40)
      })
      const before = await layoutOf(page)
      expect(before.scrollY).toBe(40)
      expect(await hydrated(page)).toBe(false)

      release()
      await page.waitForLoadState('load')
      await page.waitForLoadState('networkidle')
      await expect.poll(() => hydrated(page)).toBe(true)
      // Two frames, so that the effects of that commit have run.
      await page.evaluate(
        () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
      )
      if (width === 390 && name === '商业') {
        await expect(currentCategory(page)).toBeInViewport({ ratio: 1 })
      }
      expect(await layoutOf(page)).toEqual(before)
      expect(await page.evaluate(() => (window as unknown as { shifted: number }).shifted)).toBe(0)
    })
  }
}
