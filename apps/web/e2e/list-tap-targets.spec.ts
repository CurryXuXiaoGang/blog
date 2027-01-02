/**
 * Tap areas of list titles and pagination links below 1024px (post-listing /
 * 列表标题与翻页链接的点击范围).
 *
 * Every test empties the tables it filled: the other specs assert against an empty database.
 */
import { test, expect, type Locator, type Page } from '@playwright/test'
import { signIn } from './auth'
import {
  clearPosts,
  clearWorkingCopies,
  seedPosts,
  seedWorkingCopies,
  setViews,
  type SeedPost,
} from './seed'
import { boxOf, expectNoOverlap, expectTapTarget } from './tap'

const NAME = '列表标题与翻页链接的点击范围'
const WIDTHS = [320, 390]
// Every link is at least this wide (globals.css, design.md §7), so one character has some room.
const LINK_MIN_WIDTH = 24

const post = (n: number, title: string): SeedPost => ({
  slug: `post-${n}`,
  title,
  publishedAt: new Date(Date.UTC(2026, 10, n)).toISOString(),
  tags: ['软件', '示例'],
})

/** Two neighbours with the shortest titles there are: one Chinese character and two letters. */
const PAIR = [post(1, 'Go'), post(2, '甲')]

/** Three pages of posts, so that the second has both pagination links. */
const THREE_PAGES = Array.from({ length: 21 }, (_, i) => post(i + 1, `文章 ${i + 1}`))

const LISTS = [
  ['首页', '/'],
  ['分类页', `/tags?name=${encodeURIComponent('软件')}`],
  ['普通标签页', `/tags?name=${encodeURIComponent('示例')}`],
  ['归档页', '/archive'],
  ['作者主页', '/authors/curry/'],
] as const

const pager = (page: Page) => page.getByRole('navigation', { name: /^(分页|Pagination)$/ })

const hasNoHorizontalScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)

async function setLargeText(page: Page): Promise<void> {
  await page.setViewportSize({ width: 320, height: 640 })
  await page.addStyleTag({ content: 'html { font-size: 32px; }' })
  await expect(page.locator('html')).toHaveCSS('font-size', '32px')
}

/** The link's box is no wider than its words, whatever its tap area is. */
async function expectBoxOfItsText(link: Locator): Promise<void> {
  const text = await link.evaluate((el) => {
    const range = document.createRange()
    range.selectNodeContents(el)
    return range.getBoundingClientRect().width
  })
  const wanted = Math.max(text, LINK_MIN_WIDTH)
  expect(
    Math.abs((await boxOf(link)).width - wanted),
    '链接盒子宽与文字宽之差',
  ).toBeLessThanOrEqual(1)
}

/** Reached by keyboard, the focus ring is drawn around the link's own box. */
async function expectFocusRingOnBox(page: Page, link: Locator): Promise<void> {
  await link.focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  await expect(link).toBeFocused()
  await expect(link).not.toHaveCSS('outline-style', 'none')
  await expectBoxOfItsText(link)
}

/** No link takes the taps on the words: tried at both ends and the middle of their line. */
async function expectClearOfLinks(text: Locator): Promise<void> {
  await text.scrollIntoViewIfNeeded()
  const covered = await text.evaluate((el) => {
    const range = document.createRange()
    range.selectNodeContents(el)
    const { left, right, top, bottom } = range.getBoundingClientRect()
    return [left + 0.5, (left + right) / 2, right - 0.5].map(
      (x) => document.elementFromPoint(x, (top + bottom) / 2)?.closest('a')?.textContent ?? null,
    )
  })
  expect(covered, '页码被链接盖住').toEqual([null, null, null])
}

/** The title links of the two posts, each checked against the links of both items. */
async function titlePair(page: Page) {
  const items = page.locator('main li:has(:is(h2, h3))')
  await expect(items).toHaveCount(2)
  const titles = items.locator(':is(h2, h3) > a')
  await expect(titles).toHaveText(['甲', 'Go'])
  // The byline and the tags.
  const others = items.locator('a[href^="/authors/"], a[href^="/tags?"]')
  await expect(others).toHaveCount(6)
  return { items, titles: await titles.all(), others: await others.all() }
}

async function expectTitlesApart(titles: Locator[], others: Locator[]): Promise<void> {
  await expectNoOverlap(titles[0]!, titles[1]!)
  for (const title of titles) {
    for (const other of others) await expectNoOverlap(title, other)
  }
}

async function checkTitles(page: Page, path: string): Promise<void> {
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto(path)
    const { items, titles, others } = await titlePair(page)
    for (const [i, title] of titles.entries()) {
      await expectTapTarget(page, title)
      await expectBoxOfItsText(title)
      const summary = await boxOf(items.nth(i).locator('p').first())
      expect(Math.abs((await boxOf(title)).x - summary.x), '标题左边缘').toBeLessThanOrEqual(1)
      await expectFocusRingOnBox(page, title)
    }
    await expectTitlesApart(titles, others)
  }

  await setLargeText(page)
  const { titles, others } = await titlePair(page)
  await expectTitlesApart(titles, others)
  expect(await hasNoHorizontalScroll(page)).toBe(true)
}

/** The page number and the links of the last post are clear of both links, and these of each other. */
async function expectPagerApart(page: Page): Promise<void> {
  const links = pager(page).getByRole('link')
  await expect(links).toHaveCount(2)
  const number = pager(page).locator('span')
  await expectNoOverlap(links.nth(0), links.nth(1))
  for (const link of await links.all()) await expectNoOverlap(link, number)
  await expectClearOfLinks(number)
  const above = page.getByRole('main').getByRole('listitem').last().getByRole('link')
  await expect(above).not.toHaveCount(0)
  for (const link of await links.all()) {
    for (const other of await above.all()) await expectNoOverlap(link, other)
  }
}

async function expectPagerTargets(page: Page): Promise<void> {
  await expectPagerApart(page)
  for (const link of await pager(page).getByRole('link').all()) {
    await expectTapTarget(page, link)
    await expectBoxOfItsText(link)
    await expectFocusRingOnBox(page, link)
  }
}

test.afterEach(() => clearPosts())

for (const locale of ['zh-CN', 'en-US']) {
  test.describe(`${NAME} ${locale}`, () => {
    test.use({ locale })

    for (const [place, path] of LISTS) {
      test(`${NAME} / ${place}的短标题`, async ({ page }) => {
        seedPosts(PAIR)
        await checkTitles(page, path)
      })
    }

    test(`${NAME} / 翻页`, async ({ page }) => {
      seedPosts(THREE_PAGES)
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 800 })
        await page.goto('/?page=2')
        await expectPagerTargets(page)
      }

      await setLargeText(page)
      await expectPagerApart(page)
      expect(await hasNoHorizontalScroll(page)).toBe(true)
    })
  })
}

// The same component elsewhere. The English words, the narrowest, at the narrowest width.
test.describe(`${NAME} 其他翻页`, () => {
  test.use({ locale: 'en-US', viewport: { width: 320, height: 640 } })

  test(`${NAME} / 排行榜的翻页`, async ({ page }) => {
    seedPosts(THREE_PAGES)
    for (const { slug } of THREE_PAGES) setViews(slug, 1)
    await page.goto('/ranking?page=2')
    await expectPagerTargets(page)
  })

  test(`${NAME} / 写作页文章列表的翻页`, async ({ page, context }) => {
    clearWorkingCopies()
    try {
      seedPosts(THREE_PAGES)
      seedWorkingCopies()
      await signIn(context, 'author')
      await page.goto('/write?page=2', { waitUntil: 'networkidle' })
      await expectPagerTargets(page)
    } finally {
      clearWorkingCopies()
    }
  })
})
