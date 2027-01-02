/** The small picture beside a listed post (post-listing / 列表里的小图). */
import { randomUUID } from 'node:crypto'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { signIn } from './auth'
import { screenshot } from './image-samples'
import { clearMedia, clearPosts, seedLikes, seedPosts, setViews } from './seed'
import { boxOf, expectNoOverlap } from './tap'

const SITE = 'http://localhost:3100'
const THUMBS = '**/media/*-thumb.jpg'
const TITLE = '带小图的文章'
const SUMMARY = '摘要'
const SURFACE_WARM = 'rgb(243, 244, 245)'

test.beforeEach(async ({ context }) => {
  clearPosts()
  clearMedia()
  await signIn(context, 'author')
})

test.afterAll(() => {
  clearPosts()
  clearMedia()
})

/** Uploads one image, publishes a post showing it, then reads on as a visitor. */
async function seedCovered(page: Page): Promise<void> {
  const { buffer, mimeType } = await screenshot(page, 600, 400)
  const uploaded = await page.request.put(`/api/v1/admin/media/${randomUUID()}`, {
    headers: { Origin: SITE, 'Content-Type': mimeType },
    data: buffer,
  })
  expect(uploaded.status()).toBe(201)
  const { url } = (await uploaded.json()) as { url: string }
  seedPosts([
    {
      slug: 'covered',
      title: TITLE,
      summary: SUMMARY,
      body: `![示例](${url})`,
      tags: ['软件'],
      publishedAt: '2026-12-26T04:00:00Z',
    },
  ])
  // The interface of a signed-in account follows the account, not the browser.
  await page.context().clearCookies()
}

const list = (page: Page) => page.locator('main section').getByRole('list')
const item = (page: Page) => list(page).getByRole('listitem')
/** The two halves of an item with a picture. */
const words = (page: Page) => item(page).locator(':scope > div').first()
const cover = (page: Page) => item(page).locator(':scope > div').last()

const hasNoHorizontalScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)

const isLoaded = (image: Locator) =>
  image.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)

/** Where the title, the summary and the picture's box are. */
async function places(page: Page) {
  return [
    await boxOf(item(page).getByRole('heading')),
    await boxOf(item(page).locator('p')),
    await boxOf(cover(page)),
  ]
}

/** On a phone: nothing of the picture is asked for, and the words take the whole item. */
async function expectNoCoverOnPhone(page: Page): Promise<void> {
  const asked: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('-thumb.jpg')) asked.push(request.url())
  })
  await page.goto('/')
  await expect(item(page)).toHaveCount(1)
  // The picture is in the page, so that asking for nothing says something.
  await expect(item(page).locator('img')).toHaveCount(1)
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await page.waitForLoadState('networkidle')

  expect(asked).toEqual([])
  await expect(cover(page)).toBeHidden()
  expect((await boxOf(words(page))).width).toBe((await boxOf(item(page))).width)
}

test('列表里的小图 / 手机上没有小图', async ({ page, browser, baseURL }) => {
  await seedCovered(page)
  await page.setViewportSize({ width: 375, height: 720 })
  await expectNoCoverOnPhone(page)

  const context = await browser.newContext({
    baseURL: baseURL!,
    locale: 'zh-CN',
    javaScriptEnabled: false,
    viewport: { width: 375, height: 720 },
  })
  try {
    await expectNoCoverOnPhone(await context.newPage())
  } finally {
    await context.close()
  }
})

for (const width of [640, 1280]) {
  test(`列表里的小图 / 晚到或打不开都不跳 — ${width}`, async ({ page }) => {
    await seedCovered(page)
    await page.setViewportSize({ width, height: 800 })

    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    await page.route(THUMBS, async (route) => {
      await held
      await route.continue()
    })
    await page.goto('/', { waitUntil: 'domcontentloaded' })
    const image = cover(page).locator('img')
    await expect(image).toHaveCount(1)
    expect(await isLoaded(image)).toBe(false)
    const before = await places(page)
    expect([before[2]!.width, before[2]!.height]).toEqual([120, 80])

    await page.waitForTimeout(3000)
    release()
    await expect.poll(() => isLoaded(image), { timeout: 30_000 }).toBe(true)
    expect(await places(page)).toEqual(before)
    expect(await hasNoHorizontalScroll(page)).toBe(true)

    // At once, so that it can fail before the page has hydrated.
    await page.unroute(THUMBS)
    await page.route(THUMBS, (route) => route.fulfill({ status: 429 }))
    await page.goto('/')
    await expect(cover(page).locator('img')).toHaveCount(0)
    await expect(cover(page)).toBeVisible()
    await expect(cover(page)).toHaveCSS('background-color', SURFACE_WARM)
    expect(await places(page)).toEqual(before)
    expect(await hasNoHorizontalScroll(page)).toBe(true)
  })
}

test('列表里的小图 / 没有合格的', async ({ page }) => {
  seedPosts([
    {
      slug: 'elsewhere',
      title: TITLE,
      body: '![外站](https://elsewhere.invalid/a.png)',
      publishedAt: '2026-12-26T04:00:00Z',
    },
  ])
  const asked: string[] = []
  page.on('request', (request) => {
    if (new URL(request.url()).hostname === 'elsewhere.invalid') asked.push(request.url())
  })
  await page.goto('/')

  await expect(item(page)).toHaveCount(1)
  await expect(item(page).locator('img')).toHaveCount(0)
  const { width } = await boxOf(item(page))
  expect((await boxOf(item(page).getByRole('heading'))).width).toBe(width)
  expect((await boxOf(item(page).locator('p'))).width).toBe(width)
  await page.waitForLoadState('networkidle')
  expect(asked).toEqual([])
})

for (const [name, locale, views, likes] of [
  ['中文界面', 'zh-CN', '阅读 1,204', '点赞 46'],
  ['英文界面', 'en-US', '1,204 views', '46 likes'],
] as const) {
  test.describe(name, () => {
    test.use({ locale })

    test(`列表里的小图 / ${name}`, async ({ page }) => {
      await seedCovered(page)
      setViews('covered', 1204)
      seedLikes('covered', 46)
      await page.setViewportSize({ width: 1280, height: 800 })

      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme })
        await page.goto('/')
        await expect(cover(page).locator('img')).toHaveCount(1)

        const row = await boxOf(item(page))
        const picture = await boxOf(cover(page))
        expect(Math.abs(picture.x + picture.width - (row.x + row.width))).toBeLessThanOrEqual(1)
        expect(
          Math.abs(picture.y + picture.height / 2 - (row.y + row.height / 2)),
        ).toBeLessThanOrEqual(1)
        const tag = item(page).getByRole('link', { name: '软件' })
        const tagBox = await boxOf(tag)
        expect(tagBox.x + tagBox.width).toBeLessThanOrEqual(picture.x)
        await expectNoOverlap(tag, cover(page))

        await expect(item(page).getByRole('link', { name: 'curry' })).toBeVisible()
        await expect(item(page).getByText(views, { exact: true })).toBeAttached()
        await expect(item(page).getByText(likes, { exact: true })).toBeAttached()
        await expect(list(page).getByRole('img')).toHaveCount(0)
        await expect(cover(page)).toHaveText('')
        if (locale === 'en-US') {
          // Only what the author wrote is in Chinese.
          const text = (await item(page).textContent())!
          const own = [TITLE, SUMMARY, '软件'].reduce((rest, each) => rest.replace(each, ''), text)
          expect(own).not.toMatch(/\p{Script=Han}/u)
        }
        expect(await hasNoHorizontalScroll(page)).toBe(true)
        const { violations } = await new AxeBuilder({ page }).analyze()
        expect(
          violations.filter(({ impact }) => impact === 'serious' || impact === 'critical'),
          colorScheme,
        ).toEqual([])
      }

      await page.setViewportSize({ width: 320, height: 640 })
      await page.goto('/')
      await expect(item(page)).toHaveCount(1)
      expect(await hasNoHorizontalScroll(page)).toBe(true)
    })
  })
}

test('列表里的小图 / 读屏与键盘', async ({ page }) => {
  await seedCovered(page)
  await page.goto('/')
  await expect(cover(page).locator('img')).toHaveCount(1)
  await expect(list(page).getByRole('img')).toHaveCount(0)

  // The tag of each element inside the list that takes the focus.
  const focused: string[] = []
  for (let step = 0; step < 80; step += 1) {
    await page.keyboard.press('Tab')
    const tag = await list(page).evaluate((el) =>
      el.contains(document.activeElement) ? document.activeElement!.tagName : null,
    )
    if (tag) focused.push(tag)
    else if (focused.length > 0) break
  }
  // The title, the byline and the tag; never the picture or its box.
  expect(focused).toEqual(['A', 'A', 'A'])
})
