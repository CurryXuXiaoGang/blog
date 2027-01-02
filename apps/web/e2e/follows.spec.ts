/**
 * e2e tests for following an author (author-follows): the button on the author page and on the
 * author card of an article, and the followed authors' posts at /following. scripts/e2e.sh
 * switches follows on. `SCREENSHOTS=1` also takes the pictures the owner reviews.
 */
import AxeBuilder from '@axe-core/playwright'
import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { resetFakeAuth, signIn } from './auth'
import { asAnswered } from './flight'
import { screenshot } from './image-samples'
import { OWNER_SAMPLES } from './owner-samples'
import { addresses, expectWithout, postIds, SITE } from './reactions'
import {
  addWriter,
  clearAuthors,
  clearFollows,
  clearMedia,
  clearPosts,
  openWriting,
  removeWriter,
  seedAuthor,
  seedFollows,
  seedPosts,
  unpublish,
  type SeedPost,
} from './seed'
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

// ─── 作者卡片上的按钮 ───────────────────────────────────────────────────────────

const ARTICLE = '/posts/lin-1/'

/** The author card this width shows; its twin is hidden by the style sheet. */
const authorCard = (page: Page) =>
  page.getByRole('region', { name: /^(关于作者|About the author)$/ })
const onCard = (page: Page, name = '关注') =>
  authorCard(page).getByRole('button', { name, exact: true })
const cardNotice = (page: Page) => authorCard(page).getByRole('status')
const previousAndNext = (page: Page) =>
  page.getByRole('navigation', { name: /^(上一篇与下一篇|Previous and next posts)$/ })

async function readyOnCard(page: Page, name = '关注'): Promise<void> {
  await expect(onCard(page, name)).toHaveAttribute('aria-disabled', 'false')
}

/**
 * The notice is all on the screen, and nothing lies over it: at its middle and near its corners it
 * is what a pointer would reach.
 */
async function expectInFront(page: Page, notice = cardNotice(page)): Promise<void> {
  await notice.evaluate((el) => el.scrollIntoView({ block: 'end' }))
  const covered = await notice.evaluate((el) => {
    const { left, right, top, bottom } = el.getBoundingClientRect()
    const width = document.documentElement.clientWidth
    const off = left < 0 || right > width || top < 0 || bottom > window.innerHeight
    const points = [
      [(left + right) / 2, (top + bottom) / 2],
      [left + 4, top + 4],
      [right - 4, top + 4],
      [left + 4, bottom - 4],
      [right - 4, bottom - 4],
    ]
    return [
      ...(off ? [`off the screen: ${left} ${top} ${right} ${bottom}`] : []),
      ...points
        .filter(([x, y]) => !el.contains(document.elementFromPoint(x!, y!)))
        .map(([x, y]) => `covered at ${x} ${y}`),
    ]
  })
  expect(covered).toEqual([])
  expect(await sideways(page)).toBe(0)
}

test('关注和取消关注 / 关注再取消：文章页关注，作者主页与重新载入后一致', async ({
  page,
  context,
}) => {
  await signIn(context, 'reader')
  await page.goto(ARTICLE)
  await readyOnCard(page)
  const answer = saved(page)
  await onCard(page).click()
  await answer
  await expect(onCard(page, '已关注')).toHaveAttribute('aria-pressed', 'true')

  await page.goto(PAGE)
  await ready(page, '已关注')
  await click(page, '已关注')

  await page.goto(ARTICLE)
  await readyOnCard(page)
  await page.reload()
  await readyOnCard(page)
  await expect(onCard(page)).toHaveAttribute('aria-pressed', 'false')
})

test('关注和取消关注 / 两份卡片：点一份，换了宽度看另一份也变了', async ({ page, context }) => {
  await signIn(context, 'reader')
  const asked = addresses(page)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto(ARTICLE)
  await readyOnCard(page)
  const answer = saved(page)
  await onCard(page).click()
  await answer

  await page.setViewportSize({ width: 375, height: 800 })
  await expect(onCard(page, '已关注')).toHaveAttribute('aria-pressed', 'true')
  expect(asked.filter((url) => url === `${SITE}${FOLLOWS}/state`)).toHaveLength(1)
})

test('关注和取消关注 / 按钮的脚本没下来：卡片写「暂时读不出来」，点卡片里的「重试」后可以关注', async ({
  page,
  context,
}) => {
  await signIn(context, 'reader')
  // What the page's HTML names is let through; everything asked for later is not.
  const html = await (await page.request.get(ARTICLE)).text()
  const named = new Set([...html.matchAll(/<script\b[^>]*\ssrc="([^"]+)"/g)].map(([, src]) => src))
  const later = (url: URL) => url.pathname.endsWith('.js') && !named.has(url.pathname)
  await page.route(later, (route) => route.abort())
  await page.goto(ARTICLE)

  // The buttons of likes lost their script too, and say so for themselves.
  const rail = page.getByRole('group', { name: '互动' })
  await expect(cardNotice(page)).toContainText('暂时读不出来')
  await expect(rail.getByText('暂时读不出来')).toBeVisible()
  // The notice stands where the button was.
  await expect(onCard(page)).toHaveCount(0)

  await page.unroute(later)
  await cardNotice(page).getByRole('button', { name: '重试' }).click()
  await readyOnCard(page)
  await expect(authorCard(page).getByText('暂时读不出来')).toHaveCount(0)
  // The other notice is not the card's to take away.
  await expect(rail.getByRole('button', { name: '重试' })).toBeVisible()
  const answer = saved(page)
  await onCard(page).click()
  await answer
  await expect(onCard(page, '已关注')).toHaveAttribute('aria-pressed', 'true')
})

for (const width of [1280, 375]) {
  test(`关注和取消关注 / 文章页没登录 ${width}px：提示能关掉，别的位置不动`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    const asked = addresses(page)
    await page.goto(ARTICLE)
    await readyOnCard(page)
    await onCard(page).scrollIntoViewIfNeeded()
    const others = [onCard(page), authorCard(page), heading(page), previousAndNext(page)]
    const before = await Promise.all(others.map(boxOf))

    await onCard(page).click()
    await expect(cardNotice(page)).toContainText('登录后才能关注')
    // On a phone the header's link is folded away, and still there.
    const header = page
      .getByRole('banner')
      .getByRole('link', { name: '登录', includeHidden: true })
      .first()
    await expect(cardNotice(page).getByRole('link', { name: '登录' })).toHaveAttribute(
      'href',
      (await header.getAttribute('href'))!,
    )
    expect(await Promise.all(others.map(boxOf))).toEqual(before)
    await expectTapTarget(page, cardNotice(page).getByRole('button', { name: '关闭' }))
    await expectInFront(page)
    expect(await seriousViolations(page)).toEqual([])

    await cardNotice(page).getByRole('button', { name: '关闭' }).click()
    await expect(cardNotice(page)).toBeEmpty()
    await expect(onCard(page)).toBeFocused()

    await onCard(page).click()
    await page.keyboard.press('Escape')
    await expect(cardNotice(page)).toBeEmpty()
    await expect(onCard(page)).toBeFocused()
    expect(asked.filter((url) => url.includes(FOLLOWS))).toEqual([])
  })

  // Both copies hold the notice, one of them hidden: a real key press runs both listeners.
  test(`关注和取消关注 / 文章页保存失败 ${width}px：真按 Escape，焦点回到看得见的按钮`, async ({
    page,
    context,
  }) => {
    await signIn(context, 'reader')
    await page.route(`**${FOLLOWS}`, (route) => route.fulfill({ status: 500 }))
    await page.setViewportSize({ width, height: 800 })
    await page.goto(ARTICLE)
    await readyOnCard(page)
    const retry = cardNotice(page).getByRole('button', { name: '重试' })

    await onCard(page).click()
    await expectInFront(page)
    await retry.focus()
    await page.keyboard.press('Escape')
    await expect(retry).toHaveCount(0)
    await expect(onCard(page)).toBeFocused()

    await onCard(page).click()
    await expect(retry).toBeVisible()
    await page.evaluate(() => (document.activeElement as HTMLElement).blur())
    await page.keyboard.press('Escape')
    await expect(retry).toHaveCount(0)
    await expect(onCard(page)).toBeFocused()
  })

  test(`关注和取消关注 / 文章页自己 ${width}px：写「这是你」，卡片高度与看别人时相同`, async ({
    page,
    context,
    browser,
  }) => {
    const theirs = await browser.newContext({ locale: 'zh-CN', viewport: { width, height: 800 } })
    const other = await theirs.newPage()
    await other.goto(`${SITE}${ARTICLE}`)
    await readyOnCard(other)
    const seenByOthers = (await boxOf(authorCard(other))).height
    await theirs.close()

    await signIn(context, 'writer')
    await page.setViewportSize({ width, height: 800 })
    await page.goto(ARTICLE)
    await expect(authorCard(page).getByText('这是你', { exact: true })).toBeVisible()
    await expect(authorCard(page).getByRole('button')).toHaveCount(0)
    expect((await boxOf(authorCard(page))).height).toBe(seenByOthers)
    expect(await tabStops(page, '这是你')).toBe(0)
    expect(await seriousViolations(page)).toEqual([])
  })
}

for (const scheme of ['light', 'dark'] as const) {
  for (const width of [1280, 375]) {
    test(`关注和取消关注 / 卡片按钮的样子 ${scheme} ${width}px`, async ({ page, context }) => {
      await page.emulateMedia({ colorScheme: scheme })
      await page.setViewportSize({ width, height: 800 })
      await signIn(context, 'reader')
      await page.goto(ARTICLE)
      await readyOnCard(page)
      const looks = (name: string) =>
        onCard(page, name).evaluate((el) => {
          const { backgroundColor, borderTopColor, color } = getComputedStyle(el)
          return { backgroundColor, borderTopColor, color }
        })

      const accent = await token(page, '--accent')
      expect(await looks('关注')).toEqual({
        backgroundColor: accent,
        borderTopColor: accent,
        color: await token(page, '--accent-on'),
      })
      // As wide as the card lets anything be.
      const inside = await authorCard(page).evaluate((el) => {
        const { paddingLeft, paddingRight } = getComputedStyle(el)
        return el.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight)
      })
      const before = await boxOf(onCard(page))
      expect(before.width).toBeCloseTo(inside, 0)
      await expectTapTarget(page, onCard(page))
      expect(await tabStops(page, '关注')).toBe(1)
      expect(await sideways(page)).toBe(0)

      const answer = saved(page)
      await onCard(page).click()
      await answer
      await page.mouse.move(0, 0)
      expect(await looks('已关注')).toEqual({
        backgroundColor: 'rgba(0, 0, 0, 0)',
        borderTopColor: await token(page, '--border-input'),
        color: await token(page, '--fg'),
      })
      expect(await boxOf(onCard(page, '已关注'))).toEqual(before)
      expect(await seriousViolations(page)).toEqual([])
      await onCard(page, '已关注').focus()
      await page.keyboard.press('Shift+Tab')
      await page.keyboard.press('Tab')
      await expect(onCard(page, '已关注')).toBeFocused()
      expect(
        await onCard(page, '已关注').evaluate((el) => getComputedStyle(el).outlineStyle),
      ).not.toBe('none')
    })
  }
}

for (const locale of ['zh-CN', 'en-US'] as const) {
  const words =
    locale === 'zh-CN'
      ? { follow: '关注', prompt: '登录后才能关注', close: '关闭' }
      : { follow: 'Follow', prompt: 'Sign in to follow authors', close: 'Close' }

  test.describe(`关注和取消关注 / 卡片上的提示 ${locale}`, () => {
    test.use({ locale })

    for (const width of [320, 390, 1024]) {
      test(`${width}px：在屏幕里、没被盖住，没有横向滚动`, async ({ page }) => {
        await page.setViewportSize({ width, height: 640 })
        await page.goto(ARTICLE)
        await readyOnCard(page, words.follow)
        expect(await sideways(page)).toBe(0)

        await onCard(page, words.follow).click()
        await expect(cardNotice(page)).toContainText(words.prompt)
        await expectInFront(page)
        if (locale === 'en-US') {
          expect(await authorCard(page).getByRole('status').innerText()).not.toMatch(/[一-鿿]/)
        }
        await cardNotice(page).getByRole('button', { name: words.close }).click()
        await expect(cardNotice(page)).toBeEmpty()
      })
    }
  })
}

test.describe('关注和取消关注 / 320px 上较长的英文提示', () => {
  test.use({ locale: 'en-US' })

  for (const [what, status, headers, said] of [
    ['超过次数', 429, { 'Retry-After': '86400' }, 'Too many actions. Please try again in 24 h'],
    ['没有保存成功', 500, {}, 'That was not saved'],
  ] as const) {
    test(`${what}：作者主页与文章卡片上都在屏幕里`, async ({ page, context }) => {
      await signIn(context, 'reader')
      await page.route(`**${FOLLOWS}`, (route) => route.fulfill({ status, headers }))
      await page.setViewportSize({ width: 320, height: 640 })

      await page.goto(PAGE)
      await ready(page, 'Follow')
      await button(page, 'Follow').click()
      await expect(notice(page)).toContainText(said)
      await expectInFront(page, notice(page))

      await page.goto(ARTICLE)
      await readyOnCard(page, 'Follow')
      await onCard(page, 'Follow').click()
      await expect(cardNotice(page)).toContainText(said)
      await expectInFront(page)
    })
  }
})

// ─── 给 owner 看的截图 ─────────────────────────────────────────────────────────

test.describe('给主人的截图', () => {
  test.skip(!process.env['SCREENSHOTS'], '只在 SCREENSHOTS=1 时生成')
  test.use({ deviceScaleFactor: 2 })

  for (const locale of ['zh-CN', 'en-US'] as const) {
    test.describe(locale, () => {
      test.use({ locale })

      for (const width of [390, 1280]) {
        test(`截图 ${locale} ${width}px`, async ({ page, context }) => {
          test.setTimeout(90_000)
          const zh = locale === 'zh-CN'
          const [follow, following, self] = zh
            ? ['关注', '已关注', '这是你']
            : ['Follow', 'Following', 'This is you']
          clearPosts()
          seedPosts(OWNER_SAMPLES.map((post) => ({ ...post, userId: LIN })))
          await page.setViewportSize({ width, height: 844 })
          const shot = (what: string, fullPage = true) =>
            page.screenshot({
              path: `${SHOTS}/owner/${what}-${zh ? 'zh' : 'en'}-${width}.png`,
              fullPage,
            })
          const article = '/posts/hosting-cost/'
          const card = async (what: string) => {
            await authorCard(page).evaluate((el) => el.scrollIntoView({ block: 'center' }))
            await page.mouse.move(0, 0)
            await shot(what, false)
          }

          await page.goto(article)
          await readyOnCard(page, follow)
          await onCard(page, follow!).click()
          await expect(cardNotice(page).getByRole('link')).toBeVisible()
          await card('signed-out-click')

          await signIn(context, 'reader')
          await page.goto(FOLLOWING)
          await expect(page.locator('main section')).toContainText(
            zh ? '还没有关注的人' : 'You don’t follow anyone yet',
          )
          await shot('following-nobody')

          await page.goto(PAGE)
          await ready(page, follow)
          await shot('author-follow')
          await page.goto(article)
          await readyOnCard(page, follow)
          await card('card-follow')
          const answer = saved(page)
          await onCard(page, follow!).click()
          await answer
          await card('card-following')
          await page.goto(PAGE)
          await ready(page, following)
          await shot('author-following')

          await page.goto('/')
          await expect(page.getByRole('navigation', { name: zh ? '排序' : 'Sort' })).toContainText(
            zh ? '喜欢' : 'Following',
          )
          await shot('home-tabs')
          await page.goto(FOLLOWING)
          await expect(page.locator('main section').getByRole('heading', { level: 3 })).toHaveCount(
            3,
          )
          await shot('following-listed')
          await page.goto('/me')
          const mine = page.getByRole('region', { name: zh ? '我关注的人' : 'People I follow' })
          await expect(mine.getByRole('listitem')).toHaveCount(1)
          await shot('me-follows')

          await signIn(context, 'writer')
          await page.goto(article)
          await expect(authorCard(page).getByText(self!, { exact: true })).toBeVisible()
          await card('card-self')
        })
      }
    })
  }
})

// ─── 喜欢 ──────────────────────────────────────────────────────────────────────

const FOLLOWING = '/following'
const LISTED = '**/api/v1/me/follows/posts*'
const READER = 'e2e-reader'

const card = (page: Page) => page.locator('main section')
const sortLinks = (page: Page, name = '排序') =>
  card(page).getByRole('navigation', { name }).getByRole('link')
const titles = (page: Page) => card(page).getByRole('heading', { level: 3 })

/** Linyi's posts, the first the newest; their addresses hold nothing a page would ask for. */
function notes(n: number, body?: string): SeedPost[] {
  return Array.from({ length: n }, (_, i) => ({
    slug: `zq7-note-${i + 1}`,
    title: `札记 ${i + 1}`,
    userId: LIN,
    tags: ['软件'],
    body: i === 0 ? body : undefined,
    publishedAt: new Date(Date.UTC(2026, 10, 28 - i)).toISOString(),
  }))
}

test('喜欢页签 / 三个都有：从分类页点「喜欢」，「喜欢」与「综合」是当前项', async ({ page }) => {
  await page.goto('/tags?name=AI')
  await expect(sortLinks(page)).toHaveText(['最新', '最热', '喜欢'])

  await sortLinks(page).nth(2).click()

  await expect(page).toHaveURL(`${SITE}${FOLLOWING}`)
  await expect(page).toHaveTitle('喜欢 · curryxu')
  await expect(sortLinks(page).nth(2)).toHaveAttribute('aria-current', 'page')
  await expect(sortLinks(page).nth(0)).not.toHaveAttribute('aria-current')
  const categories = page.getByRole('navigation', { name: '分类' })
  await expect(categories.locator('[aria-current="page"]')).toHaveText('综合')
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/)
  await expect(page.locator('link[rel="canonical"]')).toHaveCount(0)
})

test('喜欢 / 只列关注的人：草稿与下线的不在，取消关注后重新打开就没了', async ({
  page,
  context,
}) => {
  seedAuthor({ userId: 'e2e-other-writer', handle: 'zhou', name: '小周' })
  const at = (day: number) => new Date(Date.UTC(2026, 11, day)).toISOString()
  seedPosts([
    { slug: 'own-1', title: '站长的文章', publishedAt: at(3) },
    { slug: 'lin-draft', title: '草稿', userId: LIN, status: 'draft' },
    { slug: 'lin-off', title: '下线', userId: LIN, status: 'unpublished', publishedAt: at(4) },
    { slug: 'zhou-1', title: '没关注的', userId: 'e2e-other-writer', publishedAt: at(5) },
  ])
  seedFollows(READER, ['curry', 'linyi'])
  await signIn(context, 'reader')
  await page.goto(FOLLOWING)
  await expect(titles(page)).toHaveText(['站长的文章', '缓存笔记'])
  await expect(card(page)).toContainText('你关注了 2 个人')
  await expect(card(page).locator('img')).toHaveCount(0)

  clearFollows()
  seedFollows(READER, ['curry'])
  await page.reload()
  await expect(titles(page)).toHaveText(['站长的文章'])

  await card(page).getByRole('link', { name: '管理' }).click()
  await expect(page).toHaveURL(`${SITE}/me`)
})

test('喜欢 / 读取失败与翻页', async ({ page, context }) => {
  clearPosts()
  seedPosts(notes(11))
  seedFollows(READER, ['linyi'])
  await signIn(context, 'reader')
  await page.route(LISTED, (route) => route.fulfill({ status: 500 }), { times: 1 })
  await page.goto(FOLLOWING)

  await expect(card(page)).toContainText('暂时读不出来')
  const retry = card(page).getByRole('button', { name: '重试' })
  await expectTapTarget(page, retry)
  await retry.click()
  await expect(titles(page)).toHaveCount(10)

  await card(page).getByRole('link', { name: '下一页' }).click()
  await expect(page).toHaveURL(`${SITE}${FOLLOWING}?page=2`)
  await expect(titles(page)).toHaveText(['札记 11'])

  unpublish('zq7-note-11')
  await page.reload()
  await expect(card(page).getByRole('link', { name: '上一页' })).toBeVisible()
  await expect(titles(page)).toHaveCount(0)
  await expect(card(page)).not.toContainText('还没有公开的文章')
})

const WORDS = {
  'zh-CN': {
    signedOut: '登录后看你关注的人写的文章',
    signIn: '登录',
    nobody: '还没有关注的人。在文章页点作者旁边的「关注」',
    noPosts: '你关注的人还没有公开的文章',
    one: '你关注了 1 个人',
    two: '你关注了 2 个人',
    manage: '管理',
    title: '喜欢 · curryxu',
    tab: '喜欢',
    nav: '排序',
  },
  'en-US': {
    signedOut: 'Sign in to see posts by the people you follow',
    signIn: 'Sign in',
    nobody: 'You don’t follow anyone yet. Select “Follow” next to an author on a post',
    noPosts: 'The people you follow have no public posts yet',
    one: 'You follow 1 person',
    two: 'You follow 2 people',
    manage: 'Manage',
    title: 'Following · curryxu',
    tab: 'Following',
    nav: 'Sort',
  },
} as const

for (const locale of ['zh-CN', 'en-US'] as const) {
  test.describe(`喜欢 / ${locale === 'zh-CN' ? '中文' : '英文'}界面`, () => {
    test.use({ locale })

    test('没登录、没关注、没有文章、关注了 1 人与 2 人', async ({ page, context }) => {
      const words = WORDS[locale]
      seedAuthor({ userId: 'e2e-other-writer', handle: 'zhou', name: '小周' })
      const asked = addresses(page)
      await page.goto(FOLLOWING)
      await expect(card(page)).toContainText(words.signedOut)
      const header = page.getByRole('banner').getByRole('link', { name: words.signIn })
      await expect(card(page).getByRole('link', { name: words.signIn })).toHaveAttribute(
        'href',
        (await header.getAttribute('href'))!,
      )
      await expect(titles(page)).toHaveCount(0)
      await expect(page).toHaveTitle(words.title)
      await expect(sortLinks(page, words.nav).last()).toHaveText(words.tab)
      expect(asked.filter((url) => url.includes(FOLLOWS))).toEqual([])

      await signIn(context, 'reader')
      await page.reload()
      await expect(card(page)).toContainText(words.nobody)
      await expect(card(page).getByRole('link', { name: words.manage })).toHaveCount(0)

      seedFollows(READER, ['zhou'])
      await page.reload()
      await expect(card(page)).toContainText(words.noPosts)
      await expect(card(page)).toContainText(words.one)

      seedFollows(READER, ['linyi'])
      await page.reload()
      await expect(card(page)).toContainText(words.two)
      await expect(card(page).getByRole('link', { name: words.manage })).toHaveAttribute(
        'href',
        '/me',
      )
      await expect(titles(page)).toHaveText(['缓存笔记'])
    })

    for (const scheme of ['light', 'dark'] as const) {
      test(`手机与无障碍 320px ${scheme}：有内容与没内容`, async ({ page, context }) => {
        await page.emulateMedia({ colorScheme: scheme })
        await page.setViewportSize({ width: 320, height: 640 })
        const words = WORDS[locale]
        clearPosts()
        seedPosts(notes(11))

        async function check(state: string): Promise<void> {
          await expect(card(page)).toBeVisible()
          expect(await sideways(page), state).toBe(0)
          // One row of tabs: the bar of the current one sits on the divider under them.
          const tops = await sortLinks(page, words.nav).evaluateAll((tabs) =>
            tabs.map((tab) => tab.getBoundingClientRect().top),
          )
          expect(new Set(tops).size, state).toBe(1)
          for (const control of await page.locator('main a:visible, main button:visible').all()) {
            const { width, height } = await boxOf(control)
            const name = `${state}: ${await control.innerText()}`
            expect.soft(width, name).toBeGreaterThanOrEqual(44)
            expect.soft(height, name).toBeGreaterThanOrEqual(44)
          }
          expect(await seriousViolations(page), state).toEqual([])
          await page.screenshot({
            path: `${SHOTS}/following-${state}-${locale}-${scheme}-320.png`,
            fullPage: true,
          })
        }

        await page.goto(FOLLOWING)
        await expect(card(page)).toContainText(words.signedOut)
        await check('signed-out')

        await signIn(context, 'reader')
        await page.reload()
        await expect(card(page)).toContainText(words.nobody)
        await check('nobody')

        seedFollows(READER, ['linyi'])
        await page.reload()
        await expect(titles(page)).toHaveCount(10)
        await check('listed')
      })
    }
  })
}

test('关注只有本人知道 / 初始页面：带与不带登录 Cookie 的 HTML 相同', async ({
  context,
  request,
}) => {
  seedFollows(READER, ['linyi'])
  await signIn(context, 'reader')
  for (const address of ['/posts/lin-1/', PAGE, FOLLOWING]) {
    const [anonymous, signedIn] = await Promise.all(
      [request, context.request].map(async (client) => {
        const answer = await client.get(`${SITE}${address}`)
        expect(answer.status(), address).toBe(200)
        return asAnswered(await answer.text())
      }),
    )
    expect(signedIn, address).toEqual(anonymous)
  }
})

// ─── 打开这两页不透露关注了谁 ──────────────────────────────────────────────────

const IMAGE_ID = '00000000-0000-4000-8000-0000000000f1'

/** Uploads a picture as linyi and returns the address the site serves it at. */
async function uploadAsLin(context: BrowserContext, page: Page): Promise<string> {
  addWriter(LIN)
  await signIn(context, 'writer')
  await page.goto('/')
  const { buffer } = await screenshot(page, 600, 400)
  const sent = await context.request.put(`/api/v1/admin/media/${IMAGE_ID}`, {
    headers: { Origin: SITE, 'Content-Type': 'application/octet-stream' },
    data: buffer,
  })
  expect(sent.status()).toBe(201)
  return ((await sent.json()) as { url: string }).url
}

/**
 * Everything a reader can do on a page short of following a link. Returns the addresses of the
 * links in the list's rows that Tab reached, so a caller can tell that the walk got that far.
 */
async function wander(page: Page): Promise<string[]> {
  const reached: string[] = []
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  const links = page.locator('header a:visible, main a:visible, footer a:visible')
  for (const link of await links.all()) await link.hover()
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  for (let i = 0; i < 120; i += 1) {
    await page.keyboard.press('Tab')
    const here = await page.evaluate(() =>
      document.activeElement === document.body
        ? null
        : document.activeElement?.closest('main li')
          ? (document.activeElement.getAttribute('href') ?? '')
          : '',
    )
    if (here === null) break
    if (here) reached.push(decodeURIComponent(here))
  }
  await page.waitForTimeout(5000)
  return reached
}

test.describe('打开这两页不透露关注了谁', () => {
  // A writer on the list writes, and so uploads, only while open writing is on.
  test.beforeAll(() => openWriting(true))
  test.afterAll(() => openWriting(false))
  test.afterEach(() => {
    removeWriter(LIN)
    clearMedia()
  })

  for (const width of [1280, 375]) {
    test(`打开喜欢 / 点了才去 ${width}px：点任何链接之前，网址里看不出关注了谁`, async ({
      page,
      context,
    }) => {
      test.setTimeout(120_000)
      await page.setViewportSize({ width, height: 800 })
      clearPosts()
      const image = await uploadAsLin(context, page)
      const posts = notes(11, `示例正文。\n\n![示例图](${image})`)
      seedPosts(posts)
      seedFollows(READER, ['linyi'])
      const ids = await postIds(page, 11)
      await signIn(context, 'reader')

      // A page of its own, listened to from before it opens; nothing is left out.
      const reading = await context.newPage()
      await reading.setViewportSize({ width, height: 800 })
      const asked = addresses(reading)
      const secrets = [
        'linyi',
        '林一',
        IMAGE_ID,
        IMAGE_ID.replaceAll('-', ''),
        ...posts.map((post) => post.slug),
        ...ids,
      ]
      const expectNothingTold = async () => {
        expectWithout(asked, secrets)
        // No id of any kind either, and nothing set to be fetched later.
        expect(asked.filter((url) => /[0-9a-f]{8}-[0-9a-f]{4}-/.test(url))).toEqual([])
        await expect(
          reading.locator(
            'link[rel="prefetch"], link[rel="prerender"], script[type="speculationrules"]',
          ),
        ).toHaveCount(0)
      }

      await reading.goto(`${SITE}${FOLLOWING}`)
      await expect(titles(reading)).toHaveCount(10)
      await expect(card(reading).locator('img')).toHaveCount(0)
      expect(await wander(reading)).toEqual(
        expect.arrayContaining(['/posts/zq7-note-1/', PAGE, '/tags?name=软件']),
      )
      // The recording is not empty: it has the read of the list.
      expect(asked).toContain(`${SITE}/api/v1/me/follows/posts?page=1`)
      await expectNothingTold()

      await card(reading).getByRole('link', { name: '下一页' }).click()
      await expect(titles(reading)).toHaveText(['札记 11'])
      expect(await wander(reading)).toEqual(
        expect.arrayContaining(['/posts/zq7-note-11/', PAGE, '/tags?name=软件']),
      )
      await expectNothingTold()

      // Only now, by the reader's own click, is the address asked for; the recording sees it.
      await card(reading).getByRole('link', { name: '上一页' }).click()
      await expect(titles(reading)).toHaveCount(10)
      await expectNothingTold()
      await card(reading).getByRole('link', { name: '札记 1', exact: true }).click()
      await expect(reading.getByRole('img', { name: '示例图' })).toBeVisible()
      expect(asked.some((url) => url.includes('/posts/zq7-note-1/'))).toBe(true)
      expect(asked.some((url) => url.includes(IMAGE_ID.replaceAll('-', '')))).toBe(true)

      await reading.goto(`${SITE}${FOLLOWING}`)
      await card(reading).getByRole('link', { name: '林一' }).first().click()
      await expect(reading).toHaveURL(`${SITE}${PAGE}`)
      expect(asked).toContain(`${SITE}${PAGE}`)
    })
  }

  for (const width of [1280, 390]) {
    test(`喜欢 / 不放小图 ${width}px：文章有小图，打开「喜欢」一张也不请求`, async ({
      page,
      context,
    }) => {
      clearPosts()
      const image = await uploadAsLin(context, page)
      seedPosts(notes(11, `示例正文。\n\n![示例图](${image})`))
      seedFollows(READER, ['linyi'])
      await signIn(context, 'reader')

      const reading = await context.newPage()
      await reading.setViewportSize({ width, height: 800 })
      const asked = addresses(reading)
      const pictures = () => asked.filter((url) => url.includes('/media/'))
      const answer = reading.waitForResponse(LISTED)
      await reading.goto(`${SITE}${FOLLOWING}`)
      // There is a small picture to ask for: the list the browser reads names it.
      const { items } = (await (await answer).json()) as { items: { coverImageUrl: string }[] }
      const thumbnail = new URL(items[0]!.coverImageUrl).pathname
      expect(thumbnail).toContain('-thumb.jpg')

      await expect(titles(reading)).toHaveCount(10)
      await reading.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
      await reading.waitForLoadState('networkidle')
      expect(pictures()).toEqual([])
      // Said apart: a phone asks for no small picture even where a list has them.
      await expect(card(reading).locator('img, picture')).toHaveCount(0)

      if (width === 1280) {
        // The home page does ask for it, so the recording would have seen it here as well.
        await reading.goto(`${SITE}/`)
        await expect.poll(pictures).toContain(`${SITE}${thumbnail}`)
      }
    })
  }

  for (const width of [1280, 375]) {
    test(`打开我的页 ${width}px：点任何链接之前，网址里看不出关注了谁`, async ({
      page,
      context,
    }) => {
      test.setTimeout(120_000)
      clearPosts()
      const image = await uploadAsLin(context, page)
      const posts = notes(11, `示例正文。\n\n![示例图](${image})`)
      seedPosts(posts)
      seedFollows(READER, ['linyi'])
      const ids = await postIds(page, 11)
      await signIn(context, 'reader')

      // A page of its own, listened to from before it opens; nothing is left out.
      const reading = await context.newPage()
      await reading.setViewportSize({ width, height: 800 })
      const asked = addresses(reading)
      await reading.goto(`${SITE}/me`)
      const author = followed(reading).getByRole('link', { name: '林一' })
      await expect(author).toBeVisible()
      await expect(reading.locator('main img')).toHaveCount(0)
      expect(await wander(reading)).toContain(PAGE)

      // The recording is not empty: it has the page itself and the read of the list.
      expect(asked).toContain(`${SITE}/me`)
      expect(asked).toContain(`${SITE}${FOLLOWS}?page=1&page_size=50`)
      expectWithout(asked, [
        'linyi',
        '林一',
        IMAGE_ID,
        IMAGE_ID.replaceAll('-', ''),
        ...posts.map((post) => post.slug),
        ...ids,
      ])
      expect(asked.filter((url) => /[0-9a-f]{8}-[0-9a-f]{4}-/.test(url))).toEqual([])
      await expect(
        reading.locator(
          'link[rel="prefetch"], link[rel="prerender"], script[type="speculationrules"]',
        ),
      ).toHaveCount(0)

      // Only the reader's own click asks for the address, and the recording sees it.
      await author.click()
      await expect(reading).toHaveURL(`${SITE}${PAGE}`)
      expect(asked).toContain(`${SITE}${PAGE}`)
    })
  }
})

// ─── 我关注的人 ────────────────────────────────────────────────────────────────

const followed = (page: Page, name = '我关注的人') => page.getByRole('region', { name })
const rows = (page: Page, name?: string) => followed(page, name).getByRole('listitem')
const unfollow = (page: Page, author: string, name = '取消关注', section?: string) =>
  rows(page, section).filter({ hasText: author }).getByRole('button', { name, exact: true })

test('关注只有本人知道 / 网址里没有作者：文章、关注、喜欢两页、取消、导出', async ({
  page,
  context,
}) => {
  test.setTimeout(90_000)
  // An account of its own, so as not to use up an export of `reader`.
  const account = 'walrus-follows-reader'
  clearPosts()
  const posts = notes(11)
  seedPosts(posts)
  const ids = await postIds(page, 11)
  await signIn(context, 'reader', { account })
  const asked = addresses(page)

  await page.goto(`/posts/${posts[0]!.slug}/`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('札记 1')
  await ready(page)
  await click(page, '关注')

  await page.goto(FOLLOWING)
  await expect(titles(page)).toHaveCount(10)
  await card(page).getByRole('link', { name: '下一页' }).click()
  await expect(titles(page)).toHaveText(['札记 11'])

  await page.goto('/me')
  const answer = saved(page)
  await unfollow(page, '林一').click()
  await answer
  await expect(followed(page)).toContainText('还没有关注的人')

  const downloading = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出我的数据' }).click()
  await downloading

  const own = asked.filter((url) => url.includes('/api/v1/me/'))
  expect(own).toEqual(
    expect.arrayContaining([
      `${SITE}${FOLLOWS}/state`,
      `${SITE}${FOLLOWS}`,
      `${SITE}${FOLLOWS}/posts?page=1`,
      `${SITE}${FOLLOWS}/posts?page=2`,
      `${SITE}${FOLLOWS}?page=1&page_size=50`,
      `${SITE}/api/v1/me/export`,
    ]),
  )
  const followingPages = asked.filter((url) => new URL(url).pathname === FOLLOWING)
  expect(followingPages).toContain(`${SITE}${FOLLOWING}?page=2`)
  for (const url of [...own, ...followingPages]) {
    for (const word of ['linyi', '林一', LIN, account, ...ids]) expect(url).not.toContain(word)
    expect(url).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/)
    const parameters = [...new URL(url).searchParams.keys()]
    expect(parameters.filter((key) => key !== 'page' && key !== 'page_size')).toEqual([])
  }
})

const MINE = {
  'zh-CN': {
    section: '我关注的人',
    since: /^关注于 \d{4}-\d\d-\d\d$/,
    unfollow: '取消关注',
    unfollowed: '已取消关注',
    nobody: '还没有关注的人',
    data: '我的数据',
    about: '点赞、收藏、关注和昵称可以导出',
    erase: '删除我的数据',
    means: /^你的点赞、收藏、关注和昵称会马上删除，不能恢复。/,
    confirm: '确认删除',
    erased: '已删除你的点赞、收藏、关注和昵称',
  },
  'en-US': {
    section: 'People I follow',
    since: /^Followed on \d{4}-\d\d-\d\d$/,
    unfollow: 'Unfollow',
    unfollowed: 'Unfollowed',
    nobody: 'You don’t follow anyone yet',
    data: 'My data',
    about: 'You can export your likes, favorites, follows and nickname',
    erase: 'Delete my data',
    means: /^Your likes, favorites, follows and nickname are deleted right away/,
    confirm: 'Confirm deletion',
    erased: 'Your likes, favorites, follows and nickname have been deleted',
  },
} as const

for (const locale of ['zh-CN', 'en-US'] as const) {
  test.describe(`管理关注的人 / ${locale === 'zh-CN' ? '中文' : '英文'}界面`, () => {
    test.use({ locale })

    for (const scheme of ['light', 'dark'] as const) {
      test(`320px ${scheme}：取消一位、没有链接的作者、数据的说明`, async ({ page, context }) => {
        await page.emulateMedia({ colorScheme: scheme })
        await page.setViewportSize({ width: 320, height: 800 })
        const words = MINE[locale]
        // No published post: still listed, but with nothing to link to.
        seedAuthor({ userId: 'e2e-other-writer', handle: 'zhou', name: '小周' })
        seedFollows(READER, ['zhou'])
        seedFollows(READER, ['linyi'])
        await signIn(context, 'reader')
        await page.goto('/me')
        const section = followed(page, words.section)
        const shot = (what: string) =>
          page.screenshot({
            path: `${SHOTS}/me-follows-${what}-${locale}-${scheme}-320.png`,
            fullPage: true,
          })

        await expect(rows(page, words.section)).toHaveCount(2)
        await expect(rows(page, words.section).getByText(words.since)).toHaveCount(2)
        await expect(section.getByRole('link')).toHaveText(['林一'])
        await expectTapTarget(page, section.getByRole('link', { name: '林一' }))
        // With or without a link, a name takes the same height.
        const names = rows(page, words.section).locator('p:first-child')
        expect((await boxOf(names.filter({ hasText: '林一' }))).height).toBe(
          (await boxOf(names.filter({ hasText: '小周' }))).height,
        )
        const button = unfollow(page, '小周', words.unfollow, words.section)
        await expectTapTarget(page, button)
        await button.hover()
        await expect
          .poll(() => button.evaluate((el) => getComputedStyle(el).backgroundColor))
          .toBe(await token(page, '--surface-warm'))
        await page.mouse.down()
        await expect
          .poll(() => button.evaluate((el) => getComputedStyle(el).backgroundColor))
          .toBe(await token(page, '--border'))
        // Let go elsewhere, so that it is no click.
        await page.mouse.move(0, 0)
        await page.mouse.up()
        await button.focus()
        await page.keyboard.press('Shift+Tab')
        await page.keyboard.press('Tab')
        await expect(button).toBeFocused()
        expect(await button.evaluate((el) => getComputedStyle(el).outlineStyle)).not.toBe('none')
        expect(await sideways(page)).toBe(0)
        expect(await seriousViolations(page)).toEqual([])
        await shot('listed')

        await page.keyboard.press('Enter')
        await expect(section.getByRole('status').filter({ hasText: words.unfollowed })).toHaveCount(
          1,
        )
        await expect(rows(page, words.section)).toHaveCount(1)
        await expect(section.getByRole('heading', { name: words.section })).toBeFocused()
        await unfollow(page, '林一', words.unfollow, words.section).click()
        await expect(section.getByText(words.nobody, { exact: true })).toBeVisible()
        if (locale === 'en-US') {
          expect(await section.innerText()).not.toMatch(/[一-鿿]/)
        }

        const data = page.getByRole('region', { name: words.data })
        await expect(data).toContainText(words.about)
        await data.getByRole('button', { name: words.erase }).click()
        await expect(data.getByRole('group')).toHaveAccessibleDescription(words.means)
        if (locale === 'en-US') {
          expect(await data.innerText()).not.toMatch(/[一-鿿]/)
        }
        await data.getByRole('button', { name: words.confirm }).click()
        await expect(data.getByText(words.erased, { exact: true })).toBeVisible()
        expect(await sideways(page)).toBe(0)
        expect(await seriousViolations(page)).toEqual([])
        await shot('erased')
      })
    }
  })
}
