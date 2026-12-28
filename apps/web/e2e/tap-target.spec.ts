/**
 * e2e tests for the tap areas of the header and footer links (site-shell / 页眉链接的点击范围).
 *
 * Only the internal 「首页」 link is ever clicked: tests do not visit external sites.
 */
import { test, expect, type Locator, type Page } from '@playwright/test'

// Why: the spec asks for 44×44; hit testing in 0.25px steps can fall short by up to half a pixel.
const MIN_HIT_SIZE = 43.5
const PROBE_OFFSETS = [-21.5, 0, 21.5]

function headerLink(page: Page, name: string) {
  return page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name })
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
      const hits = (x: number, y: number) => document.elementFromPoint(x, y)?.closest('a') === el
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
  const name = await link.innerText()
  const viewport = page.viewportSize()!
  console.log(`tap area ${name} @ ${viewport.width}×${viewport.height}: ${width}×${height}`)
  expect.soft(misses, `「${name}」以下偏移点没有命中`).toEqual([])
  expect.soft(width, `「${name}」点击范围宽度`).toBeGreaterThanOrEqual(MIN_HIT_SIZE)
  expect.soft(height, `「${name}」点击范围高度`).toBeGreaterThanOrEqual(MIN_HIT_SIZE)
}

for (const viewport of [
  { width: 390, height: 844 },
  { width: 320, height: 640 },
  { width: 844, height: 390 },
]) {
  test(`手机宽度下页眉链接的点击范围 / ${viewport.width}×${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await page.goto('/')
    for (const name of ['首页', '账号']) await expectTapTarget(page, headerLink(page, name))
  })
}

test.describe('页眉链接的点击范围 / 390×844', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('页眉外观不变', async ({ page }) => {
    await page.goto('/')
    expect((await boxOf(page.getByRole('banner'))).height).toBe(57)
    const home = await boxOf(headerLink(page, '首页'))
    const account = await boxOf(headerLink(page, '账号'))
    expect(home.height).toBe(24)
    expect(account.height).toBe(24)
    expect(account.x - (home.x + home.width)).toBe(20)
    const { scrollWidth, clientWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }))
    expect(scrollWidth, '页面出现横向滚动').toBeLessThanOrEqual(clientWidth)
  })

  test('手机宽度下页眉链接的点击范围 / 扩大区域里点击生效', async ({ page }) => {
    await page.goto('/no-such-page')
    const box = await boxOf(headerLink(page, '首页'))
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2 - 18)
    await expect(page).toHaveURL((url) => url.pathname === '/')
  })
})
