/**
 * e2e tests for page-body ↔ header alignment (site-shell / 页面正文与页眉对齐).
 *
 * Uses the stub fixture so the auth stub is running (login page needs it when
 * cookies are present, though unauthenticated visits skip the API call).
 */
import { test, expect } from './support/stub'

/** Left-edge of the site-name link in the header. */
async function siteNameX(page: Parameters<Parameters<typeof test>[2]>[0]['page']) {
  const box = await page.getByRole('link', { name: 'curryxu' }).boundingBox()
  expect(box, '找不到站名链接').not.toBeNull()
  return box!.x
}

/** Left-edge of the first h1 on the page. */
async function h1X(page: Parameters<Parameters<typeof test>[2]>[0]['page']) {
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
  await page.goto('/login')

  const snX = await siteNameX(page)
  const titleX = await h1X(page)

  expect(Math.abs(snX - titleX), '/login 站名与标题左边缘相差超过 1px').toBeLessThanOrEqual(1)
})

// ─── /register 桌面对齐 ───────────────────────────────────────────────────────

test('页面正文与页眉对齐 / 其他页面同样对齐 — /register 1280', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/register')

  const snX = await siteNameX(page)
  const titleX = await h1X(page)

  expect(Math.abs(snX - titleX), '/register 站名与标题左边缘相差超过 1px').toBeLessThanOrEqual(1)
})

// ─── /account 桌面对齐（已登录） ──────────────────────────────────────────────

test('页面正文与页眉对齐 / 其他页面同样对齐 — /account 1280 已登录', async ({ page, stub }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!', nickname: 'alice' })
  const tokens = stub.mintTokens('alice@example.com', { accessSec: 3600, refreshSec: 86400 })
  await page.context().addCookies([
    {
      name: 'cx_access_token',
      value: tokens.accessToken,
      domain: 'localhost',
      path: '/',
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
    },
    {
      name: 'cx_refresh_token',
      value: tokens.refreshToken,
      domain: 'localhost',
      path: '/',
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
    },
  ])
  await page.goto('/account')

  const snX = await siteNameX(page)
  const titleX = await h1X(page)

  expect(Math.abs(snX - titleX), '/account 站名与标题左边缘相差超过 1px').toBeLessThanOrEqual(1)
})

// ─── /legal/terms 桌面对齐 ───────────────────────────────────────────────────

test('页面正文与页眉对齐 / 其他页面同样对齐 — /legal/terms 1280', async ({ page, stub }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  stub.setLegal({ version: '2026-12-03', terms: '<p>协议</p>', privacy: '<p>隐私</p>' })
  await page.goto('/legal/terms')

  const snX = await siteNameX(page)
  const titleX = await h1X(page)

  expect(Math.abs(snX - titleX), '/legal/terms 站名与标题左边缘相差超过 1px').toBeLessThanOrEqual(1)
})

// ─── /service-unavailable 桌面对齐 ───────────────────────────────────────────

test('页面正文与页眉对齐 / 其他页面同样对齐 — /service-unavailable 1280', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/service-unavailable')

  const snX = await siteNameX(page)
  const titleX = await h1X(page)

  expect(
    Math.abs(snX - titleX),
    '/service-unavailable 站名与标题左边缘相差超过 1px',
  ).toBeLessThanOrEqual(1)
})

// ─── /legal/unavailable 桌面对齐 ─────────────────────────────────────────────

test('页面正文与页眉对齐 / 其他页面同样对齐 — /legal/unavailable 1280', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/legal/unavailable')

  const snX = await siteNameX(page)
  const titleX = await h1X(page)

  expect(
    Math.abs(snX - titleX),
    '/legal/unavailable 站名与标题左边缘相差超过 1px',
  ).toBeLessThanOrEqual(1)
})

// ─── /login 与 /register 320 / 768 距离检查 ──────────────────────────────────

test('页面正文与页眉对齐 / 其他页面同样对齐 — /login 320', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/login')

  const snX = await siteNameX(page)
  const titleX = await h1X(page)

  expect(Math.abs(snX - titleX), '/login 320 站名与标题左边缘相差超过 1px').toBeLessThanOrEqual(1)
  expect(Math.abs(titleX - 12), '/login 320 标题距视口左边缘不等于 12px').toBeLessThanOrEqual(1)
})

test('页面正文与页眉对齐 / 其他页面同样对齐 — /login 768', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 })
  await page.goto('/login')

  const snX = await siteNameX(page)
  const titleX = await h1X(page)

  expect(Math.abs(snX - titleX), '/login 768 站名与标题左边缘相差超过 1px').toBeLessThanOrEqual(1)
  expect(Math.abs(titleX - 16), '/login 768 标题距视口左边缘不等于 16px').toBeLessThanOrEqual(1)
})

test('页面正文与页眉对齐 / 其他页面同样对齐 — /register 320', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/register')

  const snX = await siteNameX(page)
  const titleX = await h1X(page)

  expect(Math.abs(snX - titleX), '/register 320 站名与标题左边缘相差超过 1px').toBeLessThanOrEqual(
    1,
  )
  expect(Math.abs(titleX - 12), '/register 320 标题距视口左边缘不等于 12px').toBeLessThanOrEqual(1)
})

test('页面正文与页眉对齐 / 其他页面同样对齐 — /register 768', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 })
  await page.goto('/register')

  const snX = await siteNameX(page)
  const titleX = await h1X(page)

  expect(Math.abs(snX - titleX), '/register 768 站名与标题左边缘相差超过 1px').toBeLessThanOrEqual(
    1,
  )
  expect(Math.abs(titleX - 16), '/register 768 标题距视口左边缘不等于 16px').toBeLessThanOrEqual(1)
})

// ─── 表单列与标题左边缘对齐（1280 下邮箱输入框与 h1 对齐） ──────────────────────

test('页面正文与页眉对齐 / 其他页面同样对齐 — /login 表单与标题左边缘对齐 1280', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/login')

  const titleX = await h1X(page)
  const emailBox = await page.getByLabel('邮箱').boundingBox()
  expect(emailBox, '找不到邮箱输入框').not.toBeNull()

  expect(
    Math.abs(emailBox!.x - titleX),
    '/login 邮箱输入框与标题左边缘相差超过 1px',
  ).toBeLessThanOrEqual(1)
})

test('页面正文与页眉对齐 / 其他页面同样对齐 — /register 表单与标题左边缘对齐 1280', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/register')

  const titleX = await h1X(page)
  const emailBox = await page.getByLabel('邮箱').boundingBox()
  expect(emailBox, '找不到邮箱输入框').not.toBeNull()

  expect(
    Math.abs(emailBox!.x - titleX),
    '/register 邮箱输入框与标题左边缘相差超过 1px',
  ).toBeLessThanOrEqual(1)
})
