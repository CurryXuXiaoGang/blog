/**
 * e2e tests for the header 「账号」 entry (account / 账号入口与账号页).
 *
 * Uses e2e/support/stub.ts for the auth stub.
 */
import { test, expect } from './support/stub'

const NAV_NAME = '主导航'
const ACCOUNT_LINK_NAME = '账号'

// ─── 访客点击账号入口 ─────────────────────────────────────────────────────────

test('账号入口与账号页 / 访客点击账号入口', async ({ page }) => {
  await page.goto('/')
  await page
    .getByRole('navigation', { name: NAV_NAME })
    .getByRole('link', { name: ACCOUNT_LINK_NAME })
    .click()
  // Proxy redirects unauthenticated /account visits to login with next param.
  await expect(page).toHaveURL('/login?next=%2Faccount')
})

// ─── 已登录用户点击账号入口 ───────────────────────────────────────────────────

test('账号入口与账号页 / 已登录用户点击账号入口', async ({ page, stub }) => {
  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!', nickname: 'alice' })
  await page.goto('/login')
  await page.getByLabel('邮箱').fill('alice@example.com')
  await page.getByLabel('密码').fill('Abc12345!')
  await page.getByRole('button', { name: '登录' }).click()
  await expect(page).toHaveURL('/')

  await page
    .getByRole('navigation', { name: NAV_NAME })
    .getByRole('link', { name: ACCOUNT_LINK_NAME })
    .click()
  await expect(page).toHaveURL('/account')
  await expect(page.locator('main')).toContainText('alice')
  await expect(page.getByRole('button', { name: '退出登录' })).toBeVisible()
})

// ─── 点击目标尺寸 ─────────────────────────────────────────────────────────────

test('账号入口与账号页 / 账号链接点击目标不小于 24×24 CSS px', async ({ page }) => {
  await page.goto('/')
  const accountLink = page
    .getByRole('navigation', { name: NAV_NAME })
    .getByRole('link', { name: ACCOUNT_LINK_NAME })
  const box = await accountLink.boundingBox()
  expect(box, '找不到「账号」链接').not.toBeNull()
  expect(box!.width, '账号链接宽度小于 24px').toBeGreaterThanOrEqual(24)
  expect(box!.height, '账号链接高度小于 24px').toBeGreaterThanOrEqual(24)
})

// ─── 首页不预取 /account ──────────────────────────────────────────────────────

test('账号入口与账号页 / 首页不预取 /account', async ({ page }) => {
  const prefetchUrls: string[] = []
  // Capture any request whose path targets /account (excludes auth stub on port 4101).
  page.on('request', (req) => {
    const url = req.url()
    if (url.includes('/account') && !url.includes(':4101')) {
      prefetchUrls.push(url)
    }
  })
  await page.goto('/')
  // networkidle = no requests for 500ms; sufficient for Next.js prefetch inspection.
  await page.waitForLoadState('networkidle')
  expect(prefetchUrls, `检测到对 /account 的预取请求：${prefetchUrls.join(', ')}`).toHaveLength(0)
})
