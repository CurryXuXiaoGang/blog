/**
 * e2e tests for cross-site request rejection (跨站写请求被拒绝).
 *
 * Uses e2e/support/stub.ts which starts a worker-scoped auth stub on port 4101
 * and resets it before each test.
 *
 * The proxy's originGate rejects any non-safe-method request whose Origin header
 * is absent or does not match SITE_ORIGIN (http://localhost:3100).
 */
import { test, expect } from './support/stub'
import { makeSessionCookies } from './support/session'

// ─── 跨站登录请求 ─────────────────────────────────────────────────────────────

test('跨站写请求被拒绝 / 跨站登录请求', async ({ page, stub }) => {
  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!' })

  // Send a POST with a cross-site Origin header using the browser context's request.
  const response = await page.context().request.fetch('/login', {
    method: 'POST',
    headers: {
      Origin: 'https://evil.example',
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    data: 'email=alice%40example.com&password=Abc12345!',
  })

  expect(response.status(), 'cross-site POST must be rejected with 403').toBe(403)
  // No session cookie must be set.
  expect(response.headers()['set-cookie'], '跨站请求不得有 Set-Cookie').toBeUndefined()
  // The auth stub must receive no request (proxy gate fires before any action).
  expect(stub.requests, '认证服务不应收到任何请求').toHaveLength(0)
})

// ─── 跨站退出请求 ─────────────────────────────────────────────────────────────

test('跨站写请求被拒绝 / 跨站退出请求', async ({ page, stub }) => {
  // Plant a valid session directly.
  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!', nickname: 'alice' })
  const tokens = stub.mintTokens('alice@example.com', { accessSec: 3600, refreshSec: 86400 })
  await page.context().addCookies(makeSessionCookies(tokens.accessToken, tokens.refreshToken))

  // Attempt cross-site logout via the browser context's request (shares cookies).
  const response = await page.context().request.fetch('/account', {
    method: 'POST',
    headers: {
      Origin: 'https://evil.example',
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    data: '',
  })

  expect(response.status(), 'cross-site logout POST must be rejected with 403').toBe(403)
  // Auth stub must have received no requests — proxy gate fires before the action.
  expect(stub.requests, '认证服务不应收到任何请求').toHaveLength(0)

  // The session must remain intact — /account still shows nickname.
  await page.goto('/account')
  await expect(page.locator('main')).toContainText('alice')
})

// ─── 跨站注销账号请求 ─────────────────────────────────────────────────────────

test('跨站写请求被拒绝 / 跨站注销账号请求', async ({ page, stub }) => {
  // Plant a valid session directly.
  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!', nickname: 'alice' })
  const tokens = stub.mintTokens('alice@example.com', { accessSec: 3600, refreshSec: 86400 })
  await page.context().addCookies(makeSessionCookies(tokens.accessToken, tokens.refreshToken))

  // Attempt cross-site account deletion via the browser context's request (shares cookies).
  const response = await page.context().request.fetch('/account', {
    method: 'POST',
    headers: {
      Origin: 'https://evil.example',
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    data: '',
  })

  expect(response.status(), 'cross-site delete account POST must be rejected with 403').toBe(403)
  // Auth stub must have received no requests — proxy gate fires before the action.
  expect(stub.requests, '认证服务不应收到任何请求').toHaveLength(0)

  // The session must remain intact — /account still shows nickname.
  await page.goto('/account')
  await expect(page.locator('main')).toContainText('alice')
})
