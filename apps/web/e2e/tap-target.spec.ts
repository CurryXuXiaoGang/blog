/**
 * e2e tests for the tap areas of the header and footer links (site-shell / 页眉链接的点击范围).
 *
 * The only link ever clicked is the internal 「博客」; external sites are stubbed there in case it misses.
 */
import { test, expect, type Locator, type Page } from '@playwright/test'
import { stubExternalSites } from './external'

// Why: the spec asks for 44×44; hit testing in 0.25px steps can fall short by up to half a pixel.
const MIN_HIT_SIZE = 43.5
const PROBE_OFFSETS = [-21.5, 0, 21.5]

function siteName(page: Page) {
  return page.getByRole('banner').getByRole('link', { name: 'curryxu' })
}

function menuButton(page: Page) {
  return page.getByRole('banner').getByRole('button', { name: '菜单' })
}

/** The one navigation that is shown: the wide row, or the open phone menu. */
function mainNav(page: Page) {
  return page.getByRole('navigation', { name: '主导航' })
}

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox()
  expect(box, '找不到元素的盒子').not.toBeNull()
  return box!
}

/** Hit-tests the area around the link's centre, which includes what its box does not show. */
async function expectTapTarget(page: Page, link: Locator): Promise<void> {
  await link.scrollIntoViewIfNeeded()
  const box = await boxOf(link)
  const { width, height, misses } = await link.evaluate(
    (el, { cx, cy, offsets }) => {
      const hits = (x: number, y: number) =>
        document.elementFromPoint(x, y)?.closest('a, button') === el
      const reach = (dx: number, dy: number) => {
        let distance = 0
        while (distance < 500 && hits(cx + dx * (distance + 0.25), cy + dy * (distance + 0.25))) {
          distance += 0.25
        }
        return distance
      }
      return {
        width: reach(-1, 0) + reach(1, 0),
        height: reach(0, -1) + reach(0, 1),
        misses: offsets.flatMap((x) =>
          offsets.filter((y) => !hits(cx + x, cy + y)).map((y) => `(${x}, ${y})`),
        ),
      }
    },
    { cx: box.x + box.width / 2, cy: box.y + box.height / 2, offsets: PROBE_OFFSETS },
  )
  const name = (await link.getAttribute('aria-label')) ?? (await link.innerText())
  const viewport = page.viewportSize()!
  console.log(`tap area ${name} @ ${viewport.width}×${viewport.height}: ${width}×${height}`)
  expect.soft(misses, `「${name}」以下偏移点没有命中`).toEqual([])
  expect.soft(width, `「${name}」点击范围宽度`).toBeGreaterThanOrEqual(MIN_HIT_SIZE)
  expect.soft(height, `「${name}」点击范围高度`).toBeGreaterThanOrEqual(MIN_HIT_SIZE)
}

/** The rectangle that receives taps: the link's box, widened by its ::after if it has one. */
async function tapRectOf(link: Locator) {
  return link.evaluate((el) => {
    const box = el.getBoundingClientRect()
    const after = getComputedStyle(el, '::after')
    const hasAfter = after.content !== 'none'
    const width = Math.max(box.width, hasAfter ? parseFloat(after.width) : 0)
    const height = Math.max(box.height, hasAfter ? parseFloat(after.height) : 0)
    const left = box.left + box.width / 2 - width / 2
    const top = box.top + box.height / 2 - height / 2
    return { left, top, right: left + width, bottom: top + height }
  })
}

// Why: hit testing only covers each link's central 44×44, so it misses overlaps further out.
async function expectNoOverlap(first: Locator, second: Locator): Promise<void> {
  const [a, b] = await Promise.all([tapRectOf(first), tapRectOf(second)])
  const overlaps = a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
  expect(overlaps, `两个点击范围重叠:${JSON.stringify([a, b])}`).toBe(false)
}

async function expectTapTargets(page: Page, controls: Locator[]): Promise<void> {
  for (const control of controls) await expectTapTarget(page, control)
  for (const [index, first] of controls.entries()) {
    for (const second of controls.slice(index + 1)) await expectNoOverlap(first, second)
  }
}

async function expectNoHorizontalScroll(page: Page): Promise<void> {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }))
  expect(scrollWidth, '页面出现横向滚动').toBeLessThanOrEqual(clientWidth)
}

for (const viewport of [
  { width: 390, height: 844 },
  { width: 320, height: 640 },
]) {
  test(`手机宽度下页眉链接的点击范围 / ${viewport.width}×${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await page.goto('/')
    await expectTapTargets(page, [siteName(page), menuButton(page)])

    await menuButton(page).click()
    const links = mainNav(page).getByRole('link')
    await expect(links).toHaveText(['博客', '我的秘书', '每日 AI 新闻', '账号', '我的秘书'])
    await expectTapTargets(page, await links.all())
  })
}

test.describe('页眉链接的点击范围 / 844×390', () => {
  test.use({ viewport: { width: 844, height: 390 } })

  test('页眉外观不变', async ({ page }) => {
    await page.goto('/')
    expect((await boxOf(page.getByRole('banner'))).height).toBe(65)
    const items = mainNav(page).getByRole('listitem').locator(':scope > a, :scope > button')
    await expect(items).toHaveText(['博客', '我的秘书', '每日 AI 新闻', '下载', '账号'])
    const controls = [siteName(page), ...(await items.all())]
    const boxes = await Promise.all(controls.map(boxOf))
    for (const box of boxes) expect(box.height).toBe(48)
    // Why from 2: the space after the site name is free; only the items are 32px apart.
    for (let i = 2; i < boxes.length; i++) {
      expect(boxes[i].x - (boxes[i - 1].x + boxes[i - 1].width)).toBeCloseTo(32, 0)
    }
    await expectTapTargets(page, controls)
    await expectNoHorizontalScroll(page)
  })

  for (const offset of [-18, 18]) {
    test(`扩大区域里点击生效 / 中心偏移 ${offset}px`, async ({ page, context }) => {
      // Why: a click that misses could land on an entry that leaves the site.
      await stubExternalSites(context)
      await page.goto('/no-such-page')
      const box = await boxOf(mainNav(page).getByRole('link', { name: '博客' }))
      expect(box.width / 2, '点击处没有超出链接本身').toBeLessThan(Math.abs(offset))
      await page.mouse.click(box.x + box.width / 2 + offset, box.y + box.height / 2)
      await expect(page).toHaveURL((url) => url.pathname === '/')
    })
  }
})

function footerLink(page: Page, name: string) {
  return page.getByRole('contentinfo').getByRole('link', { name })
}

const FOOTER_NAMES = ['用户协议', '隐私政策']

for (const viewport of [
  { width: 390, height: 844 },
  { width: 320, height: 640 },
]) {
  test(`手机宽度下页脚链接的点击范围 / ${viewport.width}×${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await page.goto('/')
    for (const name of FOOTER_NAMES) await expectTapTarget(page, footerLink(page, name))
    await expectNoOverlap(footerLink(page, FOOTER_NAMES[0]), footerLink(page, FOOTER_NAMES[1]))
  })
}

test('页脚链接换行时范围不重叠', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/')
  // Why: only the links grow, so that they wrap while the rest of the page keeps its size.
  await page.addStyleTag({ content: 'footer a { font-size: 3rem; }' })
  await expect(footerLink(page, FOOTER_NAMES[0])).toHaveCSS('font-size', '48px')
  const [terms, privacy] = await Promise.all(
    FOOTER_NAMES.map((name) => boxOf(footerLink(page, name))),
  )
  expect(privacy.y, '两个链接没有换行').not.toBe(terms.y)
  for (const name of FOOTER_NAMES) await expectTapTarget(page, footerLink(page, name))
  await expectNoOverlap(footerLink(page, FOOTER_NAMES[0]), footerLink(page, FOOTER_NAMES[1]))
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }))
  expect(scrollWidth, '页面出现横向滚动').toBeLessThanOrEqual(clientWidth)
})

test('页脚外观不变', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  expect((await boxOf(page.getByRole('contentinfo'))).height).toBe(57)
  for (const name of FOOTER_NAMES) {
    expect((await boxOf(footerLink(page, name))).height).toBe(24)
  }
})
