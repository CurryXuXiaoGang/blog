/**
 * e2e tests for following an author (author-follows), on the author page. scripts/e2e.sh switches
 * follows on.
 */
import AxeBuilder from '@axe-core/playwright'
import { test, expect, type Page } from '@playwright/test'
import { resetFakeAuth, signIn } from './auth'
import { addresses, SITE } from './reactions'
import { clearAuthors, clearFollows, clearPosts, seedAuthor, seedPosts } from './seed'
import { boxOf, expectTapTarget } from './tap'

// The fake login service's `writer`, so that one account can look at its own page.
const LIN = 'e2e-writer'
const FOLLOWS = '/api/v1/me/follows'
const PAGE = '/authors/linyi/'
const SHOTS = '../../.superpowers/shots'

test.beforeEach(async () => {
  await resetFakeAuth()
  seedAuthor({ userId: LIN, handle: 'linyi', name: '林一', bio: '写数据库与缓存。' })
  seedPosts([
    {
      slug: 'lin-1',
      title: '缓存笔记',
      userId: LIN,
      publishedAt: new Date(Date.UTC(2026, 10, 2)).toISOString(),
    },
  ])
})

test.afterEach(() => {
  clearFollows()
  clearPosts()
  clearAuthors()
})

const button = (page: Page, name = '关注') =>
  page.locator('main').getByRole('button', { name, exact: true })
const heading = (page: Page) => page.getByRole('heading', { level: 1 })
const firstPost = (page: Page) => page.locator('main li').first()
const notice = (page: Page) => page.locator('main').getByRole('status')

/** Resolves when the page's next follow or unfollow has been saved. */
const saved = (page: Page) =>
  page.waitForResponse(
    (r) => r.request().method() === 'PUT' && new URL(r.url()).pathname === FOLLOWS && r.ok(),
  )

async function ready(page: Page, name = '关注'): Promise<void> {
  await expect(button(page, name)).toHaveAttribute('aria-disabled', 'false')
}

async function click(page: Page, name: string): Promise<void> {
  const answer = saved(page)
  await button(page, name).click()
  await answer
}

/** What a token of the theme in use comes to, as computed styles write it. */
const token = (page: Page, name: string) =>
  page.evaluate((property) => {
    const probe = document.body.appendChild(document.createElement('i'))
    probe.style.color = `var(${property})`
    const { color } = getComputedStyle(probe)
    probe.remove()
    return color
  }, name)

const styleOf = (page: Page, name: string) =>
  button(page, name).evaluate((el) => {
    const { backgroundColor, borderTopColor, borderTopStyle, borderTopWidth, color } =
      getComputedStyle(el)
    return {
      backgroundColor,
      color,
      border: `${borderTopWidth} ${borderTopStyle}`,
      borderTopColor,
    }
  })

/** How often Tab stops on an element reading `text`, going through the whole page once. */
async function tabStops(page: Page, text: string): Promise<number> {
  await page.locator('body').click({ position: { x: 1, y: 1 } })
  let stops = 0
  for (let i = 0; i < 40; i += 1) {
    await page.keyboard.press('Tab')
    const here = await page.evaluate(() =>
      document.activeElement === document.body ? null : document.activeElement?.textContent,
    )
    if (here === null) break
    if (here === text) stops += 1
  }
  return stops
}

const sideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

async function seriousViolations(page: Page): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page }).analyze()
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => v.id)
}

test('关注和取消关注 / 关注再取消：重新载入后不变，网址里没有作者', async ({ page, context }) => {
  await signIn(context, 'reader')
  const asked = addresses(page)
  await page.goto(PAGE)
  await ready(page)
  await click(page, '关注')
  await expect(button(page, '已关注')).toHaveAttribute('aria-pressed', 'true')

  await page.reload()
  await ready(page, '已关注')
  await click(page, '已关注')
  await expect(button(page)).toHaveAttribute('aria-pressed', 'false')

  await page.reload()
  await ready(page)
  await expect(button(page)).toHaveAttribute('aria-pressed', 'false')
  const own = asked.filter((url) => url.includes('/api/v1/me/'))
  expect(own).toContain(`${SITE}${FOLLOWS}`)
  expect(own).toContain(`${SITE}${FOLLOWS}/state`)
  expect(own.filter((url) => url.includes('linyi') || url.includes('?'))).toEqual([])
})

test('关注和取消关注 / 没登录：提示与页眉一样的登录链接，什么都不动', async ({ page }) => {
  const asked = addresses(page)
  await page.goto(`${PAGE}?page=1`)
  await ready(page)
  const before = await Promise.all([button(page), heading(page), firstPost(page)].map(boxOf))

  await button(page).click()

  await expect(notice(page)).toContainText('登录后才能关注')
  const link = notice(page).getByRole('link', { name: '登录' })
  const header = page.getByRole('banner').getByRole('link', { name: '登录' })
  await expect(link).toHaveAttribute('href', (await header.getAttribute('href'))!)
  const after = await Promise.all([button(page), heading(page), firstPost(page)].map(boxOf))
  expect(after).toEqual(before)
  expect(page.url()).toBe(`${SITE}${PAGE}?page=1`)
  expect(asked.filter((url) => url.includes(FOLLOWS))).toEqual([])
  await page.screenshot({ path: `${SHOTS}/signed-out-zh.png` })
})

test('关注和取消关注 / 保存失败：回到点击前，重试后保存', async ({ page, context }) => {
  await signIn(context, 'reader')
  await page.route(`**${FOLLOWS}`, (route) => route.fulfill({ status: 500 }), { times: 1 })
  await page.goto(PAGE)
  await ready(page)
  const post = await boxOf(firstPost(page))

  await button(page).click()
  await expect(notice(page)).toContainText('没有保存成功')
  await expect(button(page)).toHaveAttribute('aria-pressed', 'false')
  expect(await boxOf(firstPost(page))).toEqual(post)

  const answer = saved(page)
  await notice(page).getByRole('button', { name: '重试' }).click()
  await answer
  await expect(button(page, '已关注')).toHaveAttribute('aria-pressed', 'true')
  await expect(notice(page)).toBeEmpty()
})

test('关注的频率限制 / 被限时按钮是禁用的样子，Escape 只收起提示', async ({ page, context }) => {
  await signIn(context, 'reader')
  await page.route(
    `**${FOLLOWS}`,
    (route) => route.fulfill({ status: 429, headers: { 'Retry-After': '30' } }),
    { times: 1 },
  )
  await page.goto(PAGE)
  await ready(page)

  await button(page).click()
  await expect(notice(page)).toContainText('操作太频繁，请在 30 秒后再试')
  await page.mouse.move(0, 0)
  expect(await styleOf(page, '关注')).toEqual({
    backgroundColor: await token(page, '--border'),
    color: await token(page, '--muted'),
    border: '1px solid',
    borderTopColor: await token(page, '--border'),
  })

  await page.keyboard.press('Escape')
  await expect(button(page)).toBeFocused()
  await expect(button(page)).toHaveAttribute('aria-disabled', 'true')
  // Out of sight, and no longer over the list.
  expect((await boxOf(notice(page))).width).toBeLessThanOrEqual(1)
})

test('关注和取消关注 / 自己：写「这是你」，没有按钮，位置不变', async ({
  page,
  context,
  browser,
}) => {
  const theirs = await browser.newContext({ locale: 'zh-CN' })
  const other = await theirs.newPage()
  await other.goto(`${SITE}${PAGE}`)
  await ready(other)
  const seenByOthers = await boxOf(firstPost(other))
  await theirs.close()

  await signIn(context, 'writer')
  await page.goto(PAGE)
  await expect(page.locator('main').getByText('这是你', { exact: true })).toBeVisible()
  await expect(page.locator('main').getByRole('button', { name: '关注' })).toHaveCount(0)
  expect(await boxOf(firstPost(page))).toEqual(seenByOthers)
  expect(await tabStops(page, '这是你')).toBe(0)
})

for (const scheme of ['light', 'dark'] as const) {
  for (const width of [1280, 375]) {
    test(`关注和取消关注 / 按钮的样子 ${scheme} ${width}px`, async ({ page, context }) => {
      await page.emulateMedia({ colorScheme: scheme })
      await page.setViewportSize({ width, height: 800 })
      await signIn(context, 'reader')
      await page.goto(PAGE)
      await ready(page)
      const shot = (what: string) =>
        page.screenshot({ path: `${SHOTS}/${what}-zh-${scheme}-${width}.png` })

      const accent = await token(page, '--accent')
      expect(await styleOf(page, '关注')).toEqual({
        backgroundColor: accent,
        color: await token(page, '--accent-on'),
        border: '1px solid',
        borderTopColor: accent,
      })
      const before = await boxOf(button(page))
      await expectTapTarget(page, button(page))
      expect(await tabStops(page, '关注')).toBe(1)
      expect(await sideways(page)).toBe(0)
      expect(await seriousViolations(page)).toEqual([])
      await page.evaluate(() => (document.activeElement as HTMLElement).blur())
      await shot('before-follow')

      await button(page).hover()
      await expect
        .poll(async () => (await styleOf(page, '关注')).backgroundColor)
        .toBe(await token(page, '--accent-hover'))
      await page.mouse.down()
      await expect
        .poll(async () => (await styleOf(page, '关注')).backgroundColor)
        .toBe(await token(page, '--accent-active'))
      // Let go elsewhere, so that it is no click.
      await page.mouse.move(0, 0)
      await page.mouse.up()

      await click(page, '关注')
      // Off the button, whose hover colour is not what is being looked at.
      await page.mouse.move(0, 0)
      expect(await styleOf(page, '已关注')).toEqual({
        backgroundColor: 'rgba(0, 0, 0, 0)',
        color: await token(page, '--fg'),
        border: '1px solid',
        borderTopColor: await token(page, '--border-input'),
      })
      expect(await boxOf(button(page, '已关注'))).toEqual(before)
      expect(await seriousViolations(page)).toEqual([])
      await shot('after-follow')

      await button(page, '已关注').focus()
      await page.keyboard.press('Shift+Tab')
      await page.keyboard.press('Tab')
      await expect(button(page, '已关注')).toBeFocused()
      const outline = await button(page, '已关注').evaluate(
        (el) => getComputedStyle(el).outlineStyle,
      )
      expect(outline).not.toBe('none')
    })

    test(`关注和取消关注 / 自己的样子 ${scheme} ${width}px`, async ({ page, context }) => {
      await page.emulateMedia({ colorScheme: scheme })
      await page.setViewportSize({ width, height: 800 })
      await signIn(context, 'writer')
      await page.goto(PAGE)
      await expect(page.locator('main').getByText('这是你', { exact: true })).toBeVisible()
      expect(await seriousViolations(page)).toEqual([])
      await page.screenshot({ path: `${SHOTS}/self-zh-${scheme}-${width}.png` })
    })
  }
}

test.describe('关注和取消关注 / 英文界面', () => {
  test.use({ locale: 'en-US' })

  /** No Chinese in the button and its notice, and none of their words cut off. */
  async function expectEnglish(page: Page, slot = notice(page).locator('..')): Promise<void> {
    expect(await slot.innerText()).not.toMatch(/[一-鿿]/)
    // The wrapper itself is narrower than its notice by design; what is inside may not be.
    const cut = await slot.evaluate((el) =>
      [...el.querySelectorAll<HTMLElement>('*')]
        .filter((each) => {
          const { left, right, width } = each.getBoundingClientRect()
          const outside = width > 0 && (left < 0 || right > document.documentElement.clientWidth)
          return outside || (each.clientWidth > 0 && each.scrollWidth > each.clientWidth)
        })
        .map((each) => each.outerHTML),
    )
    expect(cut).toEqual([])
    expect(await sideways(page)).toBe(0)
  }

  test('访客', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 })
    await page.goto(PAGE)
    await ready(page, 'Follow')
    await button(page, 'Follow').click()

    await expect(notice(page)).toContainText('Sign in to follow authors')
    await expect(notice(page).getByRole('link', { name: 'Sign in' })).toBeVisible()
    await expect(heading(page)).toHaveText('林一')
    await expectEnglish(page)
    expect(await seriousViolations(page)).toEqual([])
    await page.screenshot({ path: `${SHOTS}/signed-out-en-320.png` })
  })

  for (const scheme of ['light', 'dark'] as const) {
    for (const width of [1280, 375]) {
      test(`关注、取消与自己 ${scheme} ${width}px`, async ({ page, context }) => {
        await page.emulateMedia({ colorScheme: scheme })
        await page.setViewportSize({ width, height: 800 })
        await signIn(context, 'reader')
        await page.goto(PAGE)
        await ready(page, 'Follow')
        await expectEnglish(page)
        const shot = (what: string) =>
          page.screenshot({ path: `${SHOTS}/${what}-en-${scheme}-${width}.png` })
        await shot('before-follow')
        await click(page, 'Follow')
        await page.mouse.move(0, 0)
        await expectEnglish(page)
        await shot('after-follow')
        await click(page, 'Following')
        await expect(button(page, 'Follow')).toBeVisible()

        await signIn(context, 'writer')
        await page.reload()
        await expect(page.locator('main').getByText('This is you', { exact: true })).toBeVisible()
        await expectEnglish(page, page.getByText('This is you', { exact: true }).locator('..'))
        await shot('self')
      })
    }
  }
})
