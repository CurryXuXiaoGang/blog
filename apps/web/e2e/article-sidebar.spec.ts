/**
 * e2e tests for what stands beside an article, the author card and the table of contents, and
 * for the line under its title (post-reading; site-shell / 链接可辨识).
 */
import AxeBuilder from '@axe-core/playwright'
import { test, expect, type Locator, type Page } from '@playwright/test'
import {
  clearAuthors,
  clearPosts,
  restoreSwitches,
  seedAuthor,
  seedPosts,
  setSwitches,
  setViews,
} from './seed'

const AUTHOR = 'e2e-author-sidebar'
const BIO = '写技术'
const PARAGRAPH = '数据库索引让查询更快，缓存失效以后要重建索引。'
const SECTIONS = ['第一节', '第二节', '第三节']
const WITH_TOC = SECTIONS.map((t) => `## ${t}\n\n${`${PARAGRAPH}\n\n`.repeat(8)}`).join('\n\n')
const WIDTHS = [320, 390, 640, 768, 1023, 1024, 1280, 1440]
const LONG_NAME = 'W'.repeat(30)

test.afterEach(() => {
  clearPosts()
  clearAuthors()
})

type Seed = {
  name?: string
  bio?: string
  body?: string
  posts?: number
  views?: number
  tags?: string[]
}

/**
 * An author with `posts` published posts alike, the one at /posts/a/ among them, read `views`
 * times in all. Related posts take three or more. No two authors may share a name, and the site
 * owner is already called curry.
 */
function seed(author: Seed = {}): void {
  const { name = 'carol', bio = BIO, body = WITH_TOC, posts = 1, views = 12345, tags } = author
  seedAuthor({ userId: AUTHOR, handle: 'someone', name, bio })
  seedPosts(
    Array.from({ length: posts }, (_, i) => ({
      slug: i ? `a-${i}` : 'a',
      title: `示例 ${i}`,
      body,
      tags,
      userId: AUTHOR,
      publishedAt: new Date(Date.UTC(2026, 10, 28 - i)).toISOString(),
      // Else the database says "now", and the line under the title gets a second date.
      updatedAt: new Date(Date.UTC(2026, 10, 28 - i)).toISOString(),
    })),
  )
  setViews('a', posts > 1 ? views - 345 : views)
  if (posts > 1) setViews('a-1', 345)
}

const visible = (locator: Locator) => locator.filter({ visible: true })
const anyCard = (page: Page) => page.locator('section[aria-labelledby^="about-author"]')
const card = (page: Page) => page.getByRole('region', { name: /^(关于作者|About the author)$/ })
const cardName = (page: Page) => card(page).locator('a[href="/authors/someone/"]')
const toc = (page: Page) => page.getByRole('navigation', { name: /^(目录|Contents)$/ })
const body = (page: Page) => page.locator('[data-post-body]')
const anyToc = (page: Page) => page.locator('main [data-toc]')
/** The table of contents that this width shows. */
const shownToc = (page: Page) => visible(anyToc(page))
const titleRow = (page: Page) => shownToc(page).locator('summary')
/** The words of the title row that can be seen. */
const titleWords = (page: Page) => visible(titleRow(page).locator('span')).allTextContents()

async function box(locator: Locator) {
  const result = await locator.boundingBox()
  expect(result).not.toBeNull()
  return result!
}

/** The link of a tag under the title; what is seen of it is the ground in it. */
const tagLink = (page: Page, name: string) =>
  page.locator('article header').getByRole('link', { name, exact: true })
const groundOf = (tag: Locator) => tag.locator('span')

const noPageScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)

/** The card's pieces whose text runs out of the card; nothing inside the card hides what overflows. */
const cutOff = (page: Page) =>
  card(page).evaluate((el) => {
    const outer = el.getBoundingClientRect()
    return [...el.querySelectorAll('span, a, p, b')]
      .filter((part) => {
        const range = document.createRange()
        range.selectNodeContents(part)
        return [...range.getClientRects()].some(
          (r) =>
            r.left < outer.left - 1 ||
            r.right > outer.right + 1 ||
            r.top < outer.top - 1 ||
            r.bottom > outer.bottom + 1,
        )
      })
      .map((part) => part.textContent)
  })

async function seriousViolations(page: Page): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page }).analyze()
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => v.id)
}

/** How often Tab reaches the pen name in a card, on a page just opened, from its top to its end. */
async function tabStopsOnCardName(page: Page): Promise<number> {
  const stops = await page.evaluate(() => document.querySelectorAll('a, button, summary').length)
  let met = 0
  for (let i = 0; i < stops; i++) {
    await page.keyboard.press('Tab')
    const where = await page.evaluate(() => {
      const el = document.activeElement
      if (!el || el === document.body) return 'end'
      return el.closest('section[aria-labelledby^="about-author"]') ? 'card' : 'other'
    })
    if (where === 'end') break
    if (where === 'card') met += 1
  }
  return met
}

// ─── 作者卡片 ──────────────────────────────────────────────────────────────────

test('作者卡片 / 电脑与手机：1280px 在目录上面，375px 在正文之后', async ({ page }) => {
  seed({ posts: 18 })
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/posts/a/')

  await expect(card(page)).toHaveCount(1)
  for (const text of ['C', 'carol', BIO]) {
    await expect(card(page).getByText(text, { exact: true })).toBeVisible()
  }
  await expect(card(page).getByText('18 文章', { exact: true })).toBeVisible()
  await expect(card(page).getByText('12k 阅读', { exact: true })).toBeVisible()
  const side = await box(card(page))
  const contents = await box(toc(page))
  const text = await box(body(page))
  expect(side.x).toBeGreaterThan(text.x + text.width)
  // The gap of the article's columns.
  expect(Math.abs(contents.y - (side.y + side.height) - 24)).toBeLessThanOrEqual(1)
  expect(Math.abs(contents.x - side.x)).toBeLessThanOrEqual(1)

  await page.setViewportSize({ width: 375, height: 700 })
  await expect(card(page)).toHaveCount(1)
  for (const text of ['C', 'carol', BIO]) {
    await expect(card(page).getByText(text, { exact: true })).toBeVisible()
  }
  await expect(card(page).getByText('18 文章', { exact: true })).toBeHidden()
  await expect(card(page).getByText('12k 阅读', { exact: true })).toBeHidden()
  const below = await box(card(page))
  const narrow = await box(body(page))
  expect(below.y).toBeGreaterThanOrEqual(narrow.y + narrow.height)
  await expect(page.getByRole('region', { name: '相关文章' })).toBeVisible()
  expect((await box(page.getByRole('region', { name: '相关文章' }))).y).toBeGreaterThan(below.y)
})

test('作者卡片 / 电脑与手机：每种宽度都只有一份看得到、读得到、按得到', async ({ page }) => {
  test.setTimeout(90_000)
  seed()

  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/posts/a/', { waitUntil: 'networkidle' })
    await expect(anyCard(page), `${width}`).toHaveCount(2)
    await expect(visible(anyCard(page)), `${width}`).toHaveCount(1)
    await expect(card(page), `${width}`).toHaveCount(1)
    await expect(cardName(page), `${width}`).toHaveCount(1)
    // The hidden copy, or the column that holds it, is out of the page altogether.
    const hidden = await anyCard(page).evaluateAll(
      (cards) => cards.filter((el) => el.getClientRects().length === 0).length,
    )
    expect(hidden, `${width}`).toBe(1)
    // The pen name and, for an author who can be followed, the follow button.
    expect(await tabStopsOnCardName(page), `${width}`).toBe(2)
    await expect(card(page).getByRole('button'), `${width}`).toHaveText(['关注'])
    expect(await noPageScroll(page), `${width}`).toBe(true)
  }
})

test.describe('作者卡片 / 英文界面', () => {
  test.use({ locale: 'en-US' })

  for (const [views, reads] of [
    [12345, '12k Views'],
    [1, '1 View'],
  ] as const) {
    test(`1 篇文章，读过 ${views} 次`, async ({ page }) => {
      seed({ name: '林一', views })
      await page.goto('/posts/a/')

      for (const width of [1280, 1024, 320]) {
        await page.setViewportSize({ width, height: 800 })
        await expect(page.getByRole('region', { name: 'About the author' })).toHaveCount(1)
        await expect(cardName(page)).toHaveText('林一')
        await expect(card(page).getByText(BIO, { exact: true })).toBeVisible()
        for (const figure of ['1 Post', reads]) {
          const cell = card(page).getByText(figure, { exact: true })
          if (width >= 1024) await expect(cell).toBeVisible()
          else await expect(cell).toBeHidden()
        }
        expect(await cutOff(page), `${width}`).toEqual([])
        expect(await noPageScroll(page), `${width}`).toBe(true)
      }
    })
  }
})

test('作者卡片 / 缺一部分：阅读量关着时文章那一格占满', async ({ page }) => {
  // Recreating the api container takes a while.
  test.setTimeout(120_000)
  seed()
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/posts/a/')
  const cell = card(page).getByText('1 文章', { exact: true })
  const half = (await box(cell)).width
  try {
    setSwitches({ profiles: true, views: false, reactions: true })
    await page.reload()

    await expect(card(page)).not.toContainText('阅读')
    expect((await box(cell)).width).toBeGreaterThan(half * 1.9)
  } finally {
    restoreSwitches()
  }
})

test('作者卡片 / 作者资料关着：没有卡片与目录时右边没有空的一栏', async ({ page }) => {
  test.setTimeout(120_000)
  seed({ body: '## 一\n\n正文\n\n## 二\n\n正文' })
  await page.setViewportSize({ width: 1280, height: 800 })
  try {
    setSwitches({ profiles: false, views: true, reactions: true })
    await page.goto('/posts/a/')

    await expect(anyCard(page)).toHaveCount(0)
    await expect(toc(page)).toHaveCount(0)
    const columns = await page
      .locator('main article > div:not([role])')
      .evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length)
    expect(columns).toBe(1)
  } finally {
    restoreSwitches()
  }
})

test('作者卡片 / 笔名以表情或长字开头：第一个字是完整的表情', async ({ page }) => {
  seed({ name: '👨‍👩‍👧一家' })
  await page.goto('/posts/a/')

  for (const width of [320, 1024]) {
    await page.setViewportSize({ width, height: 800 })
    await expect(card(page).getByText('👨‍👩‍👧', { exact: true })).toBeVisible()
    expect(await cutOff(page), `${width}`).toEqual([])
  }
})

for (const scheme of ['light', 'dark'] as const) {
  test(`作者卡片 / 笔名以表情或长字开头：30 个无空格字符 — ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme })
    seed({ name: LONG_NAME, bio: '' })
    await page.goto('/posts/a/')

    for (const width of [320, 1024]) {
      await page.setViewportSize({ width, height: 800 })
      await expect(cardName(page)).toHaveText(LONG_NAME)
      expect(await cutOff(page), `${width}`).toEqual([])
      expect(await noPageScroll(page), `${width}`).toBe(true)
      expect(await seriousViolations(page), `${width}`).toEqual([])
    }
  })
}

for (const [what, width, rootFont] of [
  ['1280px 宽、根字号 200%', 1280, '200%'],
  ['640px 宽', 640, ''],
] as const) {
  test(`作者卡片 / 放大：${what}时不重叠、不被切掉`, async ({ page }) => {
    seed()
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/posts/a/')
    await page.evaluate((size) => (document.documentElement.style.fontSize = size), rootFont)

    const row = titleRow(page)
    const wasOpen = (await titleWords(page))[1] === '收起'
    await row.click()
    expect(await titleWords(page)).toEqual(['目录', wasOpen ? '展开' : '收起'])
    await row.click()
    expect(await titleWords(page)).toEqual(['目录', wasOpen ? '收起' : '展开'])

    const about = await box(card(page))
    const contents = await box(shownToc(page))
    expect(contents.y).toBeGreaterThanOrEqual(width < 1024 ? 0 : about.y + about.height)
    const text = await box(body(page))
    const overlaps =
      about.x < text.x + text.width &&
      text.x < about.x + about.width &&
      about.y < text.y + text.height &&
      text.y < about.y + about.height
    expect(overlaps).toBe(false)
    // Beside the body, or above it on a narrower screen.
    expect(contents.x >= text.x + text.width || contents.y + contents.height <= text.y).toBe(true)
    expect(await cutOff(page)).toEqual([])
    expect(await noPageScroll(page)).toBe(true)
  })
}

test('作者卡片 / 短文章：相关文章不叠到右栏上', async ({ page }) => {
  // Long headings take more lines beside the article than in it, so the column is the taller one.
  const headings = ['一', '二', '三'].map((n) => `## ${n.repeat(90)}`)
  seed({ posts: 3, body: headings.join('\n\n') })
  await page.setViewportSize({ width: 1024, height: 800 })
  await page.goto('/posts/a/')

  const contents = await box(toc(page))
  const text = await box(body(page))
  expect(contents.y + contents.height).toBeGreaterThan(text.y + text.height)
  const related = await box(page.getByRole('region', { name: '相关文章' }))
  const apart = related.y >= contents.y + contents.height || related.x + related.width <= contents.x
  expect(apart).toBe(true)
})

test.describe('作者卡片 / 没有脚本', () => {
  test.use({ javaScriptEnabled: false })

  test('卡片随网页一起到，两种宽度各看得到一份', async ({ page }) => {
    seed()
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 800 })
      await page.goto('/posts/a/')
      await expect(card(page)).toHaveCount(1)
      await expect(cardName(page)).toBeVisible()
      await expect(card(page).getByText(BIO, { exact: true })).toBeVisible()
    }
  })
})

for (const width of [1280, 390]) {
  test(`作者卡片 / 打开时不跳 — ${width}px`, async ({ page }) => {
    seed()
    await page.setViewportSize({ width, height: 800 })
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    await page.route('**/*.js', async (route) => {
      await held
      await route.continue()
    })
    await page.goto('/posts/a/', { waitUntil: 'commit' })
    await expect(page.getByRole('contentinfo')).toBeAttached()
    // The style sheets are not held back.
    await expect(visible(anyCard(page))).toHaveCount(1)
    await expect(shownToc(page)).toHaveCount(1)
    const places = async () => [
      await box(card(page)),
      await box(shownToc(page)),
      await box(body(page)),
    ]
    const before = await places()

    release()
    await page.waitForLoadState('networkidle')
    // Only a script can tell whether the reader is signed in, and so let the button work.
    await expect(page.getByRole('button', { name: /^点赞/ })).toHaveAttribute(
      'aria-disabled',
      'false',
    )
    expect(await places()).toEqual(before)
  })
}

// ─── 文章目录 ──────────────────────────────────────────────────────────────────

/** Long enough sections that the article still fills the screen at the 35th. */
const MANY = Array.from(
  { length: 40 },
  (_, i) => `## 第 ${i + 1} 节\n\n${`${PARAGRAPH}\n\n`.repeat(5)}`,
).join('')
const tocLinks = (page: Page) => shownToc(page).getByRole('link')

test('文章目录 / 宽屏与手机：每种宽度都只有一份，标题行写「收起」或「展开」', async ({ page }) => {
  seed()
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/posts/a/')
    await expect(anyToc(page), `${width}`).toHaveCount(2)
    await expect(shownToc(page), `${width}`).toHaveCount(1)
    await expect(toc(page), `${width}`).toHaveCount(width < 1024 ? 0 : 1)
    const hidden = await anyToc(page).evaluateAll(
      (all) => all.filter((el) => el.getClientRects().length === 0).length,
    )
    expect(hidden, `${width}`).toBe(1)
    const word = width < 1024 ? '展开' : '收起'
    expect(await titleWords(page), `${width}`).toEqual(['目录', word])
    await expect(tocLinks(page), `${width}`).toHaveCount(width < 1024 ? 0 : 3)

    const row = await box(titleRow(page))
    const end = await box(titleRow(page).getByText(word, { exact: true }))
    // Beside the article the row fills the box, and has the box's padding in it.
    const inset = width < 1024 ? 0 : 16
    const rowEnd = row.x + row.width - inset
    expect(Math.abs(end.x + end.width - rowEnd), `${width}`).toBeLessThanOrEqual(1)
    if (width < 1024) {
      expect(row.height, `${width}`).toBeGreaterThanOrEqual(44)
      await titleRow(page).click()
      for (const link of await tocLinks(page).all()) {
        const { width: across, height } = await box(link)
        expect(Math.min(across, height), `${width}`).toBeGreaterThanOrEqual(44)
      }
    }
    expect(await noPageScroll(page), `${width}`).toBe(true)
  }
})

test.describe('文章目录 / 英文界面的目录', () => {
  test.use({ locale: 'en-US' })

  for (const [width, first, then] of [
    [1280, 'Hide', 'Show'],
    [320, 'Show', 'Hide'],
  ] as const) {
    test(`${width}px：${first}，按一下变 ${then}`, async ({ page }) => {
      seed()
      await page.setViewportSize({ width, height: 800 })
      await page.goto('/posts/a/')

      expect(await titleWords(page)).toEqual(['Contents', first])
      await titleRow(page).click()
      expect(await titleWords(page)).toEqual(['Contents', then])
      expect(await noPageScroll(page)).toBe(true)
    })
  }
})

for (const javaScriptEnabled of [true, false]) {
  test.describe(`文章目录 / 收起 — ${javaScriptEnabled ? '有' : '没有'}脚本`, () => {
    test.use({ javaScriptEnabled })

    test('鼠标与键盘都能收起、展开，正文不动', async ({ page }) => {
      seed()
      await page.setViewportSize({ width: 1280, height: 800 })
      await page.goto('/posts/a/')
      const before = await box(body(page))

      const press = {
        mouse: () => titleRow(page).click(),
        keyboard: async () => {
          await titleRow(page).focus()
          await page.keyboard.press('Enter')
        },
      }
      for (const toggle of [press.mouse, press.keyboard]) {
        await expect(tocLinks(page)).toHaveText(SECTIONS)
        await toggle()
        await expect(tocLinks(page)).toHaveCount(0)
        expect(await titleWords(page)).toEqual(['目录', '展开'])
        expect(await box(body(page))).toEqual(before)
        await toggle()
        await expect(tocLinks(page)).toHaveText(SECTIONS)
        expect(await titleWords(page)).toEqual(['目录', '收起'])
        expect(await box(body(page))).toEqual(before)
      }

      await page.setViewportSize({ width: 390, height: 800 })
      await expect(tocLinks(page)).toHaveCount(0)
      await titleRow(page).click()
      await expect(tocLinks(page)).toHaveText(SECTIONS)
    })
  })
}

for (const scheme of ['light', 'dark'] as const) {
  test(`文章目录 / 收起：展开与收起都没有无障碍问题 — ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme })
    seed({ body: `${WITH_TOC}\n\n### 小节\n\n正文` })
    for (const width of [320, 1280]) {
      await page.setViewportSize({ width, height: 800 })
      await page.goto('/posts/a/')
      expect(await seriousViolations(page), `${width}`).toEqual([])
      await titleRow(page).click()
      expect(await seriousViolations(page), `${width}`).toEqual([])
    }
  })
}

/** The current item of the copy that this width shows. */
const currentItem = (page: Page) => shownToc(page).locator('[aria-current="location"]')
const scrollToHeading = (page: Page, name: string) =>
  body(page)
    .getByRole('heading', { name, exact: true })
    .evaluate((el) => el.scrollIntoView())
const scrollToTop = (page: Page) => page.evaluate(() => window.scrollTo(0, 0))
/** Long enough for what follows the reader to have answered a scroll. */
const twoFrames = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
  )

/** The bar of the current item: how far it is from the edge of its card, and how it is drawn. */
const bar = (page: Page) =>
  currentItem(page).evaluate((el) => {
    const { left, height, borderLeftWidth, borderLeftColor } = getComputedStyle(el, '::before')
    const card = el.closest('[data-toc-scroll]') ?? el.closest('[data-toc]')!
    const item = el.parentElement!.getBoundingClientRect()
    return {
      fromEdge: item.left + parseFloat(left) - card.getBoundingClientRect().left,
      width: borderLeftWidth,
      height: parseFloat(height),
      color: borderLeftColor,
      text: getComputedStyle(el).color,
    }
  })

async function expectBar(page: Page) {
  const { fromEdge, width, height, color, text } = await bar(page)
  // Just inside the card's own border of 1px.
  expect(Math.abs(fromEdge - 1)).toBeLessThanOrEqual(0.5)
  expect(width).toBe('3px')
  expect(height).toBeGreaterThan(8)
  const tokens = await page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement('i'))
    const read = (token: string) => {
      probe.style.color = `var(${token})`
      return getComputedStyle(probe).color
    }
    const colors = [read('--accent'), read('--accent-text')]
    probe.remove()
    return colors
  })
  expect([color, text]).toEqual(tokens)
}

const FIVE = ['第一节', '第二节', '第三节', '第四节', '第五节']
  .map((t) => `## ${t}\n\n${`${PARAGRAPH}\n\n`.repeat(12)}`)
  .join('')

test('文章目录 / 看到哪一节就标哪一节：滚到第 3 节，再回到最上面', async ({ page }) => {
  seed({ body: FIVE })
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/posts/a/')
  await expect(currentItem(page)).toHaveCount(0)
  const columns = async () =>
    (await Promise.all([box(body(page)), box(toc(page))])).map(({ x, width }) => [x, width])
  const before = await columns()

  await scrollToHeading(page, '第三节')
  await expect(currentItem(page)).toHaveText(['第三节'])
  await expectBar(page)
  expect(await columns()).toEqual(before)

  await scrollToTop(page)
  await expect(currentItem(page)).toHaveCount(0)
  expect(await columns()).toEqual(before)
})

test('文章目录 / 看到哪一节就标哪一节：带 # 打开时不用滚动', async ({ page }) => {
  seed({ body: FIVE })
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto(`/posts/a/#${encodeURIComponent('user-content-第三节')}`)
  await expect(currentItem(page)).toHaveText(['第三节'])
})

test('文章目录 / 看到哪一节就标哪一节：小节的竖线也在卡片边上，手机上一样', async ({ page }) => {
  seed({ body: `${FIVE}### 小节\n\n${`${PARAGRAPH}\n\n`.repeat(20)}` })
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/posts/a/')
    if (width < 1024) await titleRow(page).click()
    await scrollToHeading(page, '小节')
    await expect(currentItem(page), `${width}`).toHaveText(['小节'])
    await expectBar(page)
  }
})

/** The title row stands at the very top of the box, and is what a press there meets. */
async function expectTitleRowOnTop(page: Page): Promise<number> {
  const frame = await box(toc(page))
  const row = await box(titleRow(page))
  // Just inside the box's border of 1px, and as wide as the box.
  expect(Math.abs(row.y - frame.y - 1)).toBeLessThanOrEqual(1)
  expect(Math.abs(row.x - frame.x - 1)).toBeLessThanOrEqual(1)
  expect(Math.abs(row.width - frame.width + 2)).toBeLessThanOrEqual(1)
  const met = await titleRow(page).evaluate((el) => {
    const { left, right, top, bottom } = el.getBoundingClientRect()
    // Off the rounded corners, which take no press.
    return [left + 1, left + 20, (left + right) / 2, right - 20].flatMap((x) =>
      [top + 12, bottom - 2].map((y) => el.contains(document.elementFromPoint(x, y))),
    )
  })
  expect(met).not.toContain(false)
  const surface = await card(page).evaluate((el) => getComputedStyle(el).backgroundColor)
  await expect(titleRow(page)).toHaveCSS('background-color', surface)
  await expect(titleRow(page)).toHaveCSS('box-shadow', 'none')
  return row.y + row.height
}

for (const height of [800, 500]) {
  test(`文章目录 / 很长的目录：在自己的框里滚动，标题行留在最上面 — 高 ${height}px`, async ({
    page,
  }) => {
    seed({ body: MANY })
    await page.setViewportSize({ width: 1280, height })
    await page.goto('/posts/a/')
    await scrollToHeading(page, '第 35 节')
    await expect(currentItem(page)).toHaveText(['第 35 节'])
    await twoFrames(page)

    // The card has gone with the page; the contents have not.
    await expect(card(page)).not.toBeInViewport()
    const frame = await box(toc(page))
    expect(frame.y).toBeGreaterThanOrEqual(0)
    expect(frame.y + frame.height).toBeLessThanOrEqual(height)
    expect(await toc(page).evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true)

    const rowEnd = await expectTitleRowOnTop(page)
    expect((await box(currentItem(page))).y).toBeGreaterThanOrEqual(rowEnd)

    // Marking the 35th item has scrolled the box to it, which may show the last one already.
    const pageAt = await page.evaluate(() => window.scrollY)
    const last = tocLinks(page).last()
    await toc(page).evaluate((el) => el.scrollTo(0, 0))
    await expect(last).not.toBeInViewport()
    await expectTitleRowOnTop(page)
    await toc(page).evaluate((el) => el.scrollTo(0, el.scrollHeight))
    await expect(last).toBeInViewport()
    expect(await page.evaluate(() => window.scrollY)).toBe(pageAt)
    await expectTitleRowOnTop(page)

    const words = titleRow(page).getByText('目录', { exact: true })
    const before = await box(words)
    await titleRow(page).getByText('收起', { exact: true }).click()
    await expect(tocLinks(page)).toHaveCount(0)
    expect(await titleWords(page)).toEqual(['目录', '展开'])
    expect(await box(words)).toEqual(before)
    expect(await page.evaluate(() => window.scrollY)).toBe(pageAt)
  })
}

test('文章目录 / 很长的目录：用 Tab、Shift+Tab 走到的项不被标题行盖住', async ({ page }) => {
  seed({ body: MANY })
  await page.setViewportSize({ width: 1280, height: 500 })
  await page.goto('/posts/a/')
  await tocLinks(page).nth(25).focus()
  for (const [key, step] of [
    ['Shift+Tab', -1],
    ['Tab', 1],
  ] as const) {
    for (let i = 1; i <= 20; i++) {
      await page.keyboard.press(key)
      const link = tocLinks(page).nth(step < 0 ? 25 - i : 5 + i)
      await expect(link).toBeFocused()
      const frame = await box(toc(page))
      const row = await box(titleRow(page))
      const item = await box(link)
      expect(item.y, `${key} ${i}`).toBeGreaterThanOrEqual(row.y + row.height)
      expect(item.y + item.height, `${key} ${i}`).toBeLessThanOrEqual(frame.y + frame.height)
    }
  }
})

const overToc = async (page: Page) => {
  const { x, y, width } = await box(toc(page))
  await page.mouse.move(x + width / 2, y + 100)
}
const scrollYOf = (page: Page) => page.evaluate(() => window.scrollY)

test('文章目录 / 很长的目录：用滚轮把目录滚到头以后，页面不跟着滚', async ({ page }) => {
  seed({ body: MANY })
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/posts/a/')
  // The script is here once it has marked something.
  await scrollToHeading(page, '第 1 节')
  await expect(currentItem(page)).toHaveText(['第 1 节'])
  const pageAt = await scrollYOf(page)

  await overToc(page)
  const left = () => toc(page).evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop)
  await page.mouse.wheel(0, 5000)
  await expect.poll(left).toBeLessThanOrEqual(1)
  // A browser keeps one turn of the wheel with the box it began in; these are turns of their own.
  for (let i = 0; i < 3; i++) {
    await page.waitForTimeout(700)
    await page.mouse.wheel(0, 300)
  }
  await page.waitForTimeout(300)
  expect(await scrollYOf(page)).toBe(pageAt)
})

test('文章目录 / 收起：短目录与收起的长目录上滚动滚轮，页面照样滚', async ({ page }) => {
  seed()
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/posts/a/')
  await scrollToHeading(page, '第一节')
  await expect(currentItem(page)).toHaveText(['第一节'])
  let pageAt = await scrollYOf(page)
  await overToc(page)
  await page.mouse.wheel(0, 300)
  await expect.poll(() => scrollYOf(page)).toBeGreaterThan(pageAt)

  clearPosts()
  clearAuthors()
  seed({ body: MANY })
  await page.goto('/posts/a/')
  await scrollToHeading(page, '第 1 节')
  await expect(currentItem(page)).toHaveText(['第 1 节'])
  await titleRow(page).click()
  await expect(tocLinks(page)).toHaveCount(0)
  await twoFrames(page)
  pageAt = await scrollYOf(page)
  await titleRow(page).hover()
  await page.mouse.wheel(0, 300)
  await expect.poll(() => scrollYOf(page)).toBeGreaterThan(pageAt)
})

/** Two sections so short that neither can reach the top of the screen. */
const SHORT_END = `${FIVE}## 倒数第二节\n\n一句话。\n\n## 最后一节\n\n一句话。`

for (const height of [800, 1400]) {
  test(`文章目录 / 末尾很短的一节：点哪一项标哪一项，滚到底标最后一节 — 高 ${height}px`, async ({
    page,
  }) => {
    seed({ body: SHORT_END })
    await page.setViewportSize({ width: 1280, height })
    await page.goto('/posts/a/')
    // Both copies, the one this width hides too.
    const marked = page.locator('main [data-toc] [aria-current="location"]')
    const expectMarked = (name: string) => expect(marked).toHaveText([name, name])
    const toEnd = () =>
      page.evaluate(() => document.documentElement.scrollHeight - innerHeight - scrollY)
    await scrollToHeading(page, '第一节')
    await expectMarked('第一节')

    await tocLinks(page).last().click()
    await expectMarked('最后一节')
    expect(await toEnd()).toBeLessThanOrEqual(1)
    const end = await scrollYOf(page)
    await tocLinks(page).nth(-2).click()
    await expectMarked('倒数第二节')
    expect(await scrollYOf(page)).toBe(end)
    await tocLinks(page).last().focus()
    await page.keyboard.press('Enter')
    await expectMarked('最后一节')
    await tocLinks(page).nth(-2).click()
    await expectMarked('倒数第二节')

    // The reader scrolls up a screen: the last heading above the line, as ever.
    const { x, width } = await box(body(page))
    await page.mouse.move(x + width / 2, height / 2)
    await page.mouse.wheel(0, -height)
    await expect.poll(() => scrollYOf(page)).toBe(end - height)
    await twoFrames(page)
    const above = await body(page)
      .locator('h2')
      .evaluateAll((all) =>
        all.filter((el) => el.getBoundingClientRect().top < 96).map((el) => el.textContent ?? ''),
      )
    expect(above.length).toBeGreaterThan(0)
    await expectMarked(above.at(-1)!)

    await page.mouse.wheel(0, 2 * height)
    await expect.poll(toEnd).toBeLessThanOrEqual(1)
    await expectMarked('最后一节')
  })
}

test('文章目录 / 很长的目录：第 35 项在目录框里看得见，页面没有被带着滚', async ({ page }) => {
  seed({ body: MANY })
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/posts/a/')
  // The script is here once it has marked something.
  await scrollToHeading(page, '第 1 节')
  await expect(currentItem(page)).toHaveText(['第 1 节'])

  await scrollToHeading(page, '第 35 节')
  const pageAt = await page.evaluate(() => window.scrollY)
  await expect(currentItem(page)).toHaveText(['第 35 节'])
  await twoFrames(page)
  const frame = await box(toc(page))
  const item = await box(currentItem(page))
  expect(item.y).toBeGreaterThanOrEqual(frame.y)
  expect(item.y + item.height).toBeLessThanOrEqual(frame.y + frame.height)
  expect(await page.evaluate(() => window.scrollY)).toBe(pageAt)
  await expectBar(page)

  // Before the first section again: the contents start from the first item too.
  await scrollToTop(page)
  await expect(currentItem(page)).toHaveCount(0)
  await twoFrames(page)
  const first = await box(tocLinks(page).first())
  const row = await box(titleRow(page))
  const back = await box(toc(page))
  expect(first.y).toBeGreaterThanOrEqual(row.y + row.height)
  expect(first.y + first.height).toBeLessThanOrEqual(back.y + back.height)
  await expect(tocLinks(page).first()).toBeInViewport()
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
})

test('文章目录 / 很长的目录：收起后滚动再展开，当前项仍正确、看得见', async ({ page }) => {
  seed({ body: MANY })
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/posts/a/')
  await titleRow(page).click()
  await scrollToHeading(page, '第 35 节')
  await expect(currentItem(page)).toHaveCount(1)
  await titleRow(page).click()

  await expect(currentItem(page)).toHaveText(['第 35 节'])
  await expect(currentItem(page)).toBeInViewport()
})

test('文章目录 / 很长的目录：矮屏幕上，卡片滚走后目录完整可见', async ({ page }) => {
  seed({ body: FIVE })
  await page.setViewportSize({ width: 1280, height: 500 })
  await page.goto('/posts/a/')
  await scrollToHeading(page, '第三节')

  await expect(card(page)).not.toBeInViewport()
  const { y, height } = await box(toc(page))
  expect(y).toBeGreaterThanOrEqual(0)
  expect(y + height).toBeLessThanOrEqual(500)
  expect(await toc(page).evaluate((el) => el.scrollHeight <= el.clientHeight)).toBe(true)
})

for (const scheme of ['light', 'dark'] as const) {
  test(`文章目录 / 看到哪一节就标哪一节：当前项没有无障碍问题 — ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme })
    seed({ body: FIVE })
    for (const width of [320, 1280]) {
      await page.setViewportSize({ width, height: 800 })
      await page.goto('/posts/a/')
      if (width < 1024) await titleRow(page).click()
      await scrollToHeading(page, '第三节')
      await expect(currentItem(page), `${width}`).toHaveText(['第三节'])
      expect(await seriousViolations(page), `${width}`).toEqual([])
    }
  })
}

// ─── 键盘次序 ──────────────────────────────────────────────────────────────────

for (const locale of ['zh-CN', 'en-US']) {
  test.describe(`文章页右栏 / 键盘次序 — ${locale}`, () => {
    test.use({ locale })

    test('1280px：互动栏、标题区、正文、右栏，最后是相关文章与上下篇', async ({ page }) => {
      seed({ posts: 4, tags: ['示例标签'], body: `[正文里的链接](/archive)\n\n${WITH_TOC}` })
      await page.setViewportSize({ width: 1280, height: 800 })
      await page.goto('/posts/a/', { waitUntil: 'networkidle' })
      await expect(page.getByRole('region', { name: /^(相关文章|Related posts)$/ })).toBeVisible()

      const stops: [string, string][] = []
      for (let i = 0; i < 100; i++) {
        await page.keyboard.press('Tab')
        const stop = await page.evaluate(() => {
          const el = document.activeElement
          if (!el || el === document.body) return null
          const parts = {
            rail: 'article > [role="group"]',
            title: 'article header',
            body: '[data-post-body]',
            card: 'section[aria-labelledby^="about-author"]',
            toc: '[data-toc-scroll]',
            related: 'section[aria-labelledby="related-posts"]',
            neighbours: 'article nav',
          }
          const part = Object.entries(parts).find(([, selector]) => el.closest(selector))
          return [part?.[0] ?? '', el.textContent ?? ''] as [string, string]
        })
        if (!stop) break
        if (stop[0]) stops.push(stop)
      }

      const order = stops.map(([part]) => part)
      expect(order.filter((part, i) => part !== order[i - 1])).toEqual([
        'rail',
        'title',
        'body',
        'card',
        'toc',
        'related',
        'neighbours',
      ])
      const wordsOf = (wanted: string) =>
        stops.filter(([part]) => part === wanted).map(([, words]) => words)
      expect(wordsOf('title')).toEqual(['carol', '示例标签'])
      expect(wordsOf('body')).toEqual(['正文里的链接'])
      expect(wordsOf('card')).toEqual(['carol', expect.stringMatching(/^(关注|Follow)$/)])
      expect(wordsOf('toc')[0]).toMatch(/^(目录|Contents)/)
      expect(wordsOf('toc').slice(1)).toEqual(SECTIONS)
    })
  })
}

// ─── 右栏的宽度 ────────────────────────────────────────────────────────────────

/** Where the content of the site header ends on the right. */
const headerEnd = (page: Page) =>
  page.getByRole('banner').evaluate((header) => {
    const inner = header.firstElementChild!
    return inner.getBoundingClientRect().right - parseFloat(getComputedStyle(inner).paddingRight)
  })
/** The padding on both sides of the card that holds the body. */
const sheetPadding = (page: Page) =>
  body(page).evaluate((el) => {
    const { paddingLeft, paddingRight } = getComputedStyle(el.parentElement!)
    return [paddingLeft, paddingRight]
  })

for (const locale of ['zh-CN', 'en-US']) {
  test.describe(`文章页右栏的宽度 / 右边对齐 — ${locale}`, () => {
    test.use({ locale })

    for (const width of [1024, 1280, 1440, 1920]) {
      test(`${width}px：两张卡片的右边与页眉内容对齐`, async ({ page }) => {
        seed()
        await page.setViewportSize({ width, height: 800 })
        await page.goto('/posts/a/')

        const end = await headerEnd(page)
        const about = await box(card(page))
        const contents = await box(shownToc(page).locator('..'))
        for (const side of [about, contents]) {
          expect(Math.abs(side.x + side.width - end)).toBeLessThanOrEqual(1)
        }
        expect(Math.abs(contents.x - about.x)).toBeLessThanOrEqual(1)
        expect(Math.abs(contents.width - about.width)).toBeLessThanOrEqual(1)
        // Never narrower than 16rem, and exactly that where there is no room to spare.
        expect(about.width).toBeGreaterThanOrEqual(255)
        if (width === 1024) expect(about.width).toBeLessThanOrEqual(257)
        const { width: line } = await box(body(page))
        if (width < 1280) expect(line).toBeLessThanOrEqual(42 * 16)
        else expect(line).toBe(42 * 16)
        const padding = width < 1280 ? '24px' : '32px'
        expect(await sheetPadding(page)).toEqual([padding, padding])
        expect(await noPageScroll(page)).toBe(true)
      })
    }
  })
}

test('文章页右栏的宽度 / 没有右栏、写作预览：没有作者也没有目录时只有一列', async ({ page }) => {
  // No profile for this account, so the article names nobody.
  seedPosts([
    {
      slug: 'a',
      title: '示例',
      body: '## 一\n\n正文\n\n## 二\n\n正文',
      userId: AUTHOR,
      publishedAt: '2026-12-20T04:00:00Z',
    },
  ])
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/posts/a/')

  await expect(anyCard(page)).toHaveCount(0)
  await expect(anyToc(page)).toHaveCount(0)
  const columns = await body(page).evaluate((el) =>
    getComputedStyle(el.parentElement!.parentElement!).gridTemplateColumns.split(' '),
  )
  expect(columns).toHaveLength(1)
  expect(await sheetPadding(page)).toEqual(['24px', '24px'])
})

// ─── 文章页标题区 ──────────────────────────────────────────────────────────────

for (const [locale, minutes] of [
  ['zh-CN', /^约 \d+ 分钟读完$/],
  ['en-US', /^\d+ min read$/],
] as const) {
  test.describe(`文章页标题区 / 次序与标签的位置 — ${locale}`, () => {
    test.use({ locale })

    for (const width of locale === 'en-US' ? [1280, 390, 320] : [1280, 320]) {
      test(`${width}px`, async ({ page }) => {
        // No user id: the site owner, who is called curry.
        seedPosts([
          {
            slug: 'a',
            title: '示例',
            body: '正文',
            tags: ['软件'],
            publishedAt: '2026-12-20T04:00:00Z',
            // Else the database says "now", and the line gets a second date.
            updatedAt: '2026-12-20T04:00:00Z',
          },
        ])
        setViews('a', 1204)
        await page.setViewportSize({ width, height: 800 })
        await page.goto('/posts/a/')

        const line = page.locator('main header > h1 + div')
        const byline = line.getByRole('link', { name: 'curry' })
        await expect(line.locator('time')).toHaveText('2026-12-20')
        const parts = [
          byline,
          line.locator('time'),
          line.getByText('1,204', { exact: true }),
          line.getByText(minutes),
        ]
        const boxes = []
        for (const part of parts) boxes.push(await box(part))
        // Each one to the right of the one before, or on a later line.
        for (const [i, here] of boxes.slice(1).entries()) {
          const before = boxes[i]!
          const middle = here.y + here.height / 2
          const after = middle > before.y + before.height || here.x >= before.x + before.width
          expect(after, `${i + 1}`).toBe(true)
        }
        await expect(line.getByText(minutes).locator('svg')).toHaveAttribute('aria-hidden', 'true')
        const title = await box(page.locator('h1'))
        expect(Math.abs(boxes[0]!.x - title.x)).toBeLessThanOrEqual(1)

        const tag = tagLink(page, '软件')
        const ground = await box(groundOf(tag))
        const first = boxes[0]!
        if (width < 640) {
          // A line of its own, however much room the line above has left.
          const area = await box(tag)
          for (const part of boxes) expect(area.y).toBeGreaterThanOrEqual(part.y + part.height - 1)
          expect(Math.min(area.width, area.height)).toBeGreaterThanOrEqual(44)
          expect(Math.abs(ground.x - title.x)).toBeLessThanOrEqual(1)
        } else {
          const middle = first.y + first.height / 2
          expect(Math.abs(ground.y + ground.height / 2 - middle)).toBeLessThan(2)
          const text = await box(body(page))
          expect(Math.abs(ground.x + ground.width - (text.x + text.width))).toBeLessThanOrEqual(1)
        }
        expect(await noPageScroll(page)).toBe(true)
      })
    }
  })
}

const LONG_TAGS = [1, 2, 3, 4, 5].map((n) => `示例标签${n}-${'w'.repeat(18)}`)

for (const [what, tags] of [
  ['两个标签', ['软件', '具身智能']],
  ['五个长标签', LONG_TAGS],
] as const) {
  test(`文章页标题区 / 次序与标签的位置：${what}`, async ({ page }) => {
    seed({ tags: [...tags] })
    await page.goto('/posts/a/')
    for (const width of [320, 390, 640, 1280]) {
      await page.setViewportSize({ width, height: 800 })
      const text = await box(body(page))
      const grounds: Awaited<ReturnType<typeof box>>[] = []
      for (const name of tags) grounds.push(await box(groundOf(tagLink(page, name))))
      for (const { x, width: across } of grounds) {
        expect(x, `${width}`).toBeGreaterThanOrEqual(text.x - 1)
        expect(x + across, `${width}`).toBeLessThanOrEqual(text.x + text.width + 1)
      }
      if (width >= 640 && tags.length === 2) {
        const last = grounds.at(-1)!
        expect(Math.abs(last.x + last.width - text.x - text.width), `${width}`).toBeLessThan(1.01)
      } else {
        // Whichever line of tags it is, it starts where the title does.
        const starts = grounds.filter((here, i) => i === 0 || here.y > grounds[i - 1]!.y + 1)
        if (tags.length > 2) expect(starts.length, `${width}`).toBeGreaterThan(1)
        for (const { x } of starts) expect(Math.abs(x - text.x), `${width}`).toBeLessThan(1.01)
      }
      expect(await noPageScroll(page), `${width}`).toBe(true)
    }
  })
}

// ─── 链接可辨识 ────────────────────────────────────────────────────────────────

const PALETTE = {
  light: {
    fg: 'rgb(15, 16, 17)',
    muted: 'rgb(107, 112, 120)',
    surfaceWarm: 'rgb(243, 244, 245)',
    accent: 'rgb(79, 106, 240)',
  },
  dark: {
    fg: 'rgb(247, 248, 248)',
    muted: 'rgb(138, 143, 152)',
    surfaceWarm: 'rgb(35, 36, 39)',
    accent: 'rgb(130, 150, 247)',
  },
}
const TAG = '示例标签'

for (const scheme of ['light', 'dark'] as const) {
  test(`链接可辨识 / 文章页标题下与卡片里的作者名、标签 — ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme })
    seed({ tags: [TAG] })
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/posts/a/', { waitUntil: 'networkidle' })
    const colour = PALETTE[scheme]
    const byline = page.locator('article header').getByRole('link', { name: 'carol' })
    await expect(cardName(page)).toHaveCSS('font-weight', '600')
    await expect(groundOf(tagLink(page, TAG))).toHaveCSS('background-color', colour.surfaceWarm)

    for (const [link, text] of [
      [byline, colour.muted],
      [tagLink(page, TAG), colour.muted],
      [cardName(page), colour.fg],
    ] as const) {
      // Nothing that answers to the pointer is at the very edge.
      await page.mouse.move(0, 400)
      await expect(link).toHaveCSS('text-decoration-line', 'none')
      await expect(link).toHaveCSS('color', text)
      await link.hover()
      await expect(link).toHaveCSS('text-decoration-line', 'underline')
      await expect(link).toHaveCSS('color', text)

      await page.mouse.move(0, 400)
      await expect(link).toHaveCSS('text-decoration-line', 'none')
      // Away and back, so that it is the keyboard that brings the focus.
      await link.focus()
      await page.keyboard.press('Shift+Tab')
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

test('链接可辨识 / 文章页的标签与首页列表里的样子逐项相同', async ({ page }) => {
  seed({ tags: [TAG] })
  const lookOf = (tag: Locator) =>
    tag.evaluate((link) =>
      [link, link.querySelector('span')!].map((el) => {
        const style = getComputedStyle(el)
        return [
          'color',
          'background-color',
          'border-radius',
          'padding-left',
          'padding-right',
          'font-size',
          'border',
        ].map((name) => `${name}: ${style.getPropertyValue(name)}`)
      }),
    )
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/')
    const listed = page.getByRole('main').getByRole('link', { name: TAG, exact: true })
    await expect(listed).toHaveCount(1)
    const expected = await lookOf(listed)
    await page.goto('/posts/a/')
    expect(await lookOf(tagLink(page, TAG)), `${width}`).toEqual(expected)
  }
})

test('链接可辨识 / 文章页上的作者名不在例外内：相关文章里的带下划线', async ({ page }) => {
  seed({ posts: 3 })
  await page.goto('/posts/a/')
  const names = page
    .getByRole('region', { name: '相关文章' })
    .getByRole('link', { name: 'carol', exact: true })
  await expect(names).toHaveCount(2)
  await page.mouse.move(0, 400)
  for (const name of await names.all()) {
    await expect(name).toHaveCSS('text-decoration-line', 'underline')
  }
})
