/**
 * e2e tests for page-body ↔ header alignment (site-shell / 页面正文与页眉对齐).
 */
import { test, expect, type Page } from '@playwright/test'

/** Left-edge of the site-name link in the header. */
async function siteNameX(page: Page) {
  const box = await page.getByRole('link', { name: 'curryxu' }).boundingBox()
  expect(box, '找不到站名链接').not.toBeNull()
  return box!.x
}

/** Left-edge of the first h1 on the page. */
async function h1X(page: Page) {
  const box = await page.locator('h1').first().boundingBox()
  expect(box, '找不到 h1').not.toBeNull()
  return box!.x
}

// ─── 桌面宽度下正文不贴边 ─────────────────────────────────────────────────────

test('页面正文与页眉对齐 / 桌面宽度下正文不贴边', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')

  const snX = await siteNameX(page)
  const titleX = await h1X(page)

  expect(Math.abs(snX - titleX), '站名与标题左边缘相差超过 1px').toBeLessThanOrEqual(1)
  expect(titleX, '标题距视口左边缘不足 24px').toBeGreaterThanOrEqual(24)
})

// ─── 平板宽度下正文不贴边 ─────────────────────────────────────────────────────

test('页面正文与页眉对齐 / 平板宽度下正文不贴边', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 })
  await page.goto('/')

  const snX = await siteNameX(page)
  const titleX = await h1X(page)

  expect(Math.abs(snX - titleX), '站名与标题左边缘相差超过 1px').toBeLessThanOrEqual(1)
  // Container gutter-tablet = 16px; viewport < container-max so no centering offset.
  expect(Math.abs(titleX - 16), '标题距视口左边缘不等于 16px').toBeLessThanOrEqual(1)
})

// ─── 手机宽度下正文不贴边 ─────────────────────────────────────────────────────

test('页面正文与页眉对齐 / 手机宽度下正文不贴边', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/')

  const snX = await siteNameX(page)
  const titleX = await h1X(page)

  expect(Math.abs(snX - titleX), '站名与标题左边缘相差超过 1px').toBeLessThanOrEqual(1)
  // Container gutter-phone = 12px.
  expect(Math.abs(titleX - 12), '标题距视口左边缘不等于 12px').toBeLessThanOrEqual(1)

  const noScroll = await page.evaluate(
    () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
  )
  expect(noScroll, '320px 下出现横向滚动').toBe(true)
})

// ─── 其他页面同样对齐 ─────────────────────────────────────────────────────────

test('页面正文与页眉对齐 / 其他页面同样对齐', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/no-such-page')

  const snX = await siteNameX(page)
  const titleX = await h1X(page)

  expect(Math.abs(snX - titleX), '/no-such-page 站名与标题左边缘相差超过 1px').toBeLessThanOrEqual(
    1,
  )
})
