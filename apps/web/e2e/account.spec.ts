/**
 * e2e tests for the account page, protected-path guard, and logout.
 *
 * Uses e2e/support/stub.ts which starts a worker-scoped auth stub on port 4101
 * and resets it before each test.
 */
import { test, expect } from './support/stub'

const ACCOUNT_PATH = '/account'
const LOGIN_PATH = '/login'

// ─── Helper: log in as alice ─────────────────────────────────────────────────

async function loginAsAlice(
  page: Parameters<Parameters<typeof test>[2]>[0]['page'],
  stub: Parameters<Parameters<typeof test>[2]>[0]['stub'],
) {
  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!', nickname: 'alice' })
  await page.goto(LOGIN_PATH)
  await page.getByLabel('邮箱').fill('alice@example.com')
  await page.getByLabel('密码').fill('Abc12345!')
  await page.getByRole('button', { name: '登录' }).click()
  await expect(page).not.toHaveURL(LOGIN_PATH)
}

// ─── 未登录访问账号页 ─────────────────────────────────────────────────────────

test('受保护页面需要登录 / 未登录访问账号页', async ({ page }) => {
  await page.goto(ACCOUNT_PATH)
  await expect(page).toHaveURL(`${LOGIN_PATH}?next=%2Faccount`)
  await expect(page.locator('main')).toContainText('需要登录后才能访问该页面')
  await expect(page.locator('main')).not.toContainText('alice')
})

// ─── 登录后访问账号页并退出，再访问被引导 ───────────────────────────────────

test('受保护页面需要登录 / 未登录访问账号页：登录后回到 /account', async ({ page, stub }) => {
  await page.goto(ACCOUNT_PATH)
  await expect(page).toHaveURL(`${LOGIN_PATH}?next=%2Faccount`)

  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!', nickname: 'alice' })
  await page.getByLabel('邮箱').fill('alice@example.com')
  await page.getByLabel('密码').fill('Abc12345!')
  await page.getByRole('button', { name: '登录' }).click()
  await expect(page).toHaveURL(ACCOUNT_PATH)
})

// ─── 会话已被认証服务撤销 ────────────────────────────────────────────────────

test('会话已被认证服务撤销', async ({ page, stub }) => {
  await loginAsAlice(page, stub)

  // Revoke all tokens server-side
  stub.revokeAll()

  await page.goto(ACCOUNT_PATH)
  await expect(page).toHaveURL(`${LOGIN_PATH}?next=%2Faccount`)
  await expect(page.locator('main')).toContainText('需要登录后才能访问该页面')
  await expect(page.locator('main')).not.toContainText('alice')

  // Response must have deleted both session cookies
  const cookies = await page.context().cookies()
  const accessCookie = cookies.find((c) => c.name === 'cx_access_token')
  const refreshCookie = cookies.find((c) => c.name === 'cx_refresh_token')
  expect(accessCookie).toBeUndefined()
  expect(refreshCookie).toBeUndefined()
})

// ─── 登录态页面不被共享缓存 ──────────────────────────────────────────────────

test('登录态页面不被共享缓存', async ({ page, stub }) => {
  await loginAsAlice(page, stub)

  const [response] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/account') && r.status() < 400),
    page.goto(ACCOUNT_PATH),
  ])

  const cacheControl = response?.headers()['cache-control'] ?? ''
  expect(cacheControl).toContain('no-store')
})

// ─── 已登录显示昵称与退出按钮 ────────────────────────────────────────────────

test('账号入口与账号页 / 已登录页面显示昵称「alice」与「退出登录」', async ({ page, stub }) => {
  await loginAsAlice(page, stub)
  await page.goto(ACCOUNT_PATH)
  await expect(page.locator('main')).toContainText('alice')
  await expect(page.getByRole('button', { name: '退出登录' })).toBeVisible()
})

// ─── 退出成功 ─────────────────────────────────────────────────────────────────

test('退出登录 / 退出成功', async ({ page, stub }) => {
  await loginAsAlice(page, stub)
  await page.goto(ACCOUNT_PATH)
  await page.getByRole('button', { name: '退出登录' }).click()
  await expect(page).toHaveURL('/')

  // Visiting /account again redirects to login
  await page.goto(ACCOUNT_PATH)
  await expect(page).toHaveURL(`${LOGIN_PATH}?next=%2Faccount`)
})

// ─── 认证服务不可用时退出 ────────────────────────────────────────────────────

test('退出登录 / 认证服务不可用时退出', async ({ page, stub }) => {
  await loginAsAlice(page, stub)
  await page.goto(ACCOUNT_PATH)

  // Make all auth API calls network-fail
  stub.failAll('me', { network: true })
  stub.failAll('refresh', { network: true })

  await page.getByRole('button', { name: '退出登录' }).click()
  await expect(page).toHaveURL('/')

  // Clear faults, then /account should redirect to login
  stub.failAll('me', null)
  stub.failAll('refresh', null)
  await page.goto(ACCOUNT_PATH)
  await expect(page).toHaveURL(`${LOGIN_PATH}?next=%2Faccount`)
})

// ─── 续期时网络失败不退出登录（503） ─────────────────────────────────────────

test('续期时网络失败不退出登录（503）', async ({ page, stub }) => {
  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!', nickname: 'alice' })
  // Mint expired access token + valid refresh token
  const tokens = stub.mintTokens('alice@example.com', { accessSec: -100, refreshSec: 86400 })

  // Plant cookies directly in the browser context
  const cookies = [
    {
      name: 'cx_access_token',
      value: tokens.accessToken,
      domain: 'localhost',
      path: '/',
      httpOnly: true,
      secure: true,
      sameSite: 'Lax' as const,
    },
    {
      name: 'cx_refresh_token',
      value: tokens.refreshToken,
      domain: 'localhost',
      path: '/',
      httpOnly: true,
      secure: true,
      sameSite: 'Lax' as const,
    },
  ]
  await page.context().addCookies(cookies)

  // Make refresh network-fail
  stub.failAll('refresh', { network: true })

  const response = await page.goto(ACCOUNT_PATH)
  expect(response?.status()).toBe(503)
  await expect(page).toHaveURL(ACCOUNT_PATH)
  await expect(page.locator('body')).toContainText('服务暂时不可用，请稍后重试')

  // Clear the fault and reload — should show nickname
  stub.failAll('refresh', null)
  await page.reload()
  await expect(page.locator('main')).toContainText('alice')
})

// ─── 已登录用户访问登录页 ─────────────────────────────────────────────────────

test('登录后的去向 / 已登录用户访问登录页', async ({ page, stub }) => {
  await loginAsAlice(page, stub)
  await page.goto(`${LOGIN_PATH}?next=%2Faccount`)
  await expect(page).toHaveURL(ACCOUNT_PATH)
  await expect(page.locator('main')).not.toContainText('邮箱')
})
