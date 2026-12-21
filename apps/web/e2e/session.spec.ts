/**
 * e2e tests for session management (登录态保持与续期).
 *
 * Uses e2e/support/stub.ts which starts a worker-scoped auth stub on port 4101
 * and resets it before each test.
 *
 * All tests plant tokens directly via context.addCookies (using stub.mintTokens)
 * to avoid having to go through the login UI.
 */
import { test, expect } from './support/stub'

const ACCOUNT_PATH = '/account'
const LOGIN_PATH = '/login'

// Cookie builder used throughout this file.
function makeCookies(accessToken: string, refreshToken: string) {
  return [
    {
      name: 'cx_access_token',
      value: accessToken,
      domain: 'localhost',
      path: '/',
      httpOnly: true,
      secure: true,
      sameSite: 'Lax' as const,
    },
    {
      name: 'cx_refresh_token',
      value: refreshToken,
      domain: 'localhost',
      path: '/',
      httpOnly: true,
      secure: true,
      sameSite: 'Lax' as const,
    },
  ]
}

// ─── 访问令牌过期后无感续期 ───────────────────────────────────────────────────

test('登录态保持与续期 / 访问令牌过期后无感续期', async ({ page, stub }) => {
  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!', nickname: 'alice' })
  // Plant an already-expired access token + valid refresh token.
  const tokens = stub.mintTokens('alice@example.com', { accessSec: -60, refreshSec: 86400 })
  await page.context().addCookies(makeCookies(tokens.accessToken, tokens.refreshToken))

  await page.goto(ACCOUNT_PATH)

  // The proxy must have renewed the session transparently.
  await expect(page.locator('main')).toContainText('alice')
  await expect(page).toHaveURL(ACCOUNT_PATH)
})

// ─── 续期时更换刷新令牌 ───────────────────────────────────────────────────────

test('登录态保持与续期 / 续期时更换刷新令牌', async ({ page, stub }) => {
  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!', nickname: 'alice' })

  // First renewal: expired access + R1.
  const tokens1 = stub.mintTokens('alice@example.com', { accessSec: -60, refreshSec: 86400 })
  const r1 = tokens1.refreshToken
  await page.context().addCookies(makeCookies(tokens1.accessToken, r1))

  await page.goto(ACCOUNT_PATH)
  await expect(page.locator('main')).toContainText('alice')

  // Verify the first renewal used R1.
  const refreshReqs = stub.requests.filter((r) => r.op === 'refresh')
  expect(refreshReqs).toHaveLength(1)
  expect((refreshReqs[0]!.body as Record<string, unknown>)['refreshToken']).toBe(r1)

  // R2 is the new refresh token now held by the browser (httpOnly cookies readable via context.cookies()).
  const browserCookies = await page.context().cookies()
  const r2 = browserCookies.find((c) => c.name === 'cx_refresh_token')?.value
  expect(r2, 'R2 must be present').toBeDefined()
  expect(r2, 'R2 must differ from R1').not.toBe(r1)

  // Second renewal: expire the access token again; keep R2 as refresh token.
  const expiredAccess2 = stub.mintTokens('alice@example.com', { accessSec: -60 })
  await page.context().addCookies([
    {
      name: 'cx_access_token',
      value: expiredAccess2.accessToken,
      domain: 'localhost',
      path: '/',
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
    },
    // Keep the browser's current refresh token (R2) — only overwrite access.
    {
      name: 'cx_refresh_token',
      value: r2!,
      domain: 'localhost',
      path: '/',
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
    },
  ])

  await page.goto(ACCOUNT_PATH)
  await expect(page.locator('main')).toContainText('alice')

  // The second refresh request must have used R2.
  const refreshReqs2 = stub.requests.filter((r) => r.op === 'refresh')
  expect(refreshReqs2).toHaveLength(2)
  expect((refreshReqs2[1]!.body as Record<string, unknown>)['refreshToken']).toBe(r2)
})

// ─── 刷新令牌被拒绝 ───────────────────────────────────────────────────────────

test('登录态保持与续期 / 刷新令牌被拒绝', async ({ page, stub }) => {
  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!' })
  const tokens = stub.mintTokens('alice@example.com', { accessSec: -60, refreshSec: 86400 })
  await page.context().addCookies(makeCookies(tokens.accessToken, tokens.refreshToken))

  // Revoke all tokens (simulates password reset or account suspension).
  stub.revokeAll()

  // First visit: refresh fails → redirect to login.
  await page.goto(ACCOUNT_PATH)
  await expect(page).toHaveURL(`${LOGIN_PATH}?next=%2Faccount`)

  const refreshCount1 = stub.requests.filter((r) => r.op === 'refresh').length
  expect(refreshCount1, 'First visit must have attempted a refresh').toBeGreaterThan(0)

  // Second visit: session cookies were cleared → no new refresh attempt.
  await page.goto(ACCOUNT_PATH)
  await expect(page).toHaveURL(`${LOGIN_PATH}?next=%2Faccount`)

  const refreshCount2 = stub.requests.filter((r) => r.op === 'refresh').length
  expect(refreshCount2, '第二次访问不应发出新的 refresh 请求').toBe(refreshCount1)
})

// ─── 续期时网络失败不退出登录 ─────────────────────────────────────────────────

test('登录态保持与续期 / 续期时网络失败不退出登录', async ({ page, stub }) => {
  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!', nickname: 'alice' })
  const tokens = stub.mintTokens('alice@example.com', { accessSec: -60, refreshSec: 86400 })
  await page.context().addCookies(makeCookies(tokens.accessToken, tokens.refreshToken))

  // Network failure on refresh → proxy returns 503 instead of clearing session.
  stub.failAll('refresh', { network: true })

  const response = await page.goto(ACCOUNT_PATH)
  expect(response?.status()).toBe(503)
  await expect(page).toHaveURL(ACCOUNT_PATH)
  await expect(page.locator('body')).toContainText('服务暂时不可用，请稍后重试')

  // Clear the fault; reload → renewal succeeds → page shows nickname.
  stub.failAll('refresh', null)
  await page.reload()
  await expect(page.locator('main')).toContainText('alice')
})
