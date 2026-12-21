/**
 * e2e tests for rate-limiting header forwarding (认证请求来源限流).
 *
 * Uses e2e/support/stub.ts which starts a worker-scoped auth stub on port 4101
 * and resets it before each test.
 *
 * TRUSTED_PROXY_HOPS=1: the site picks the last entry from X-Forwarded-For.
 * Note: server-log capture via webServer stdout is not readily available in
 * Playwright; the absence of credentials from logs is covered at the unit level
 * by Task 3's log-sanitisation tests.
 */
import { test, expect } from './support/stub'

// Same value configured in playwright.config.ts webServer.env.AUTH_API_SERVICE_KEY.
const E2E_SERVICE_KEY = 'e2e-test-service-key-for-playwright-only-aaaa'

// ─── 访客自带的转发头不被采信 ─────────────────────────────────────────────────

test('认证请求来源限流 / 访客自带的转发头不被采信', async ({ page, stub }) => {
  stub.setLegal({ version: '2026-12-03', terms: 'Terms', privacy: 'Privacy' })
  stub.issueCode('alice@example.com', '123456')

  // Two-entry XFF: the first (198.51.100.9) is visitor-supplied; TRUSTED_PROXY_HOPS=1
  // means only the last hop (203.0.113.7) is trusted.
  await page.setExtraHTTPHeaders({ 'X-Forwarded-For': '198.51.100.9, 203.0.113.7' })

  // sendCode
  await page.goto('/register')
  await page.getByRole('checkbox').click()
  await page.getByLabel('邮箱').fill('alice@example.com')
  await page.getByRole('button', { name: '获取验证码' }).click()
  // Wait for the cooldown button to confirm sendCode completed.
  await expect(page.getByRole('button', { name: /秒后重发/ })).toBeVisible()

  // register
  await page.getByLabel('验证码').fill('123456')
  await page.getByLabel('密码').fill('Abc12345!')
  await page.getByRole('button', { name: '注册并登录' }).click()
  await expect(page).toHaveURL('/')

  // Registration succeeded — alice is now logged in. Clear the session before
  // logging in as bob, otherwise /login would redirect away immediately.
  await page.context().clearCookies()

  // login (with a different user)
  stub.seedUser({ email: 'bob@example.com', password: 'Bob12345!' })
  await page.goto('/login')
  await page.getByLabel('邮箱').fill('bob@example.com')
  await page.getByLabel('密码').fill('Bob12345!')
  await page.getByRole('button', { name: '登录' }).click()
  await expect(page).not.toHaveURL('/login')

  // All three operations must carry the service key and the trusted client IP.
  for (const op of ['sendCode', 'register', 'login'] as const) {
    const req = stub.requests.find((r) => r.op === op)
    expect(req, `${op} request must reach the stub`).toBeDefined()
    expect(req!.headers['x-service-key'], `${op}: x-service-key`).toBe(E2E_SERVICE_KEY)
    expect(req!.headers['x-trusted-client-ip'], `${op}: x-trusted-client-ip`).toBe('203.0.113.7')
    expect(
      req!.headers['x-trusted-client-ip'],
      `${op}: must not forward the visitor-supplied hop`,
    ).not.toBe('198.51.100.9')
  }
})

// ─── 取不到合法来源地址时只带服务密钥 ─────────────────────────────────────────

test('认证请求来源限流 / 取不到合法来源地址时只带服务密钥', async ({ page, stub }) => {
  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!' })

  // "unknown" is not a valid IP — resolveClientIp returns null → only service key is sent.
  // Using an explicit invalid value avoids relying on the absence of the header
  // (Next.js adds x-forwarded-for: ::1 based on the socket address when no XFF is present).
  await page.setExtraHTTPHeaders({ 'X-Forwarded-For': 'unknown' })
  await page.goto('/login')
  await page.getByLabel('邮箱').fill('alice@example.com')
  await page.getByLabel('密码').fill('Abc12345!')
  await page.getByRole('button', { name: '登录' }).click()
  await expect(page).not.toHaveURL('/login')

  const loginReq = stub.requests.find((r) => r.op === 'login')
  expect(loginReq, 'login request must reach the stub').toBeDefined()
  expect(loginReq!.headers['x-service-key'], '必须带服务密钥').toBe(E2E_SERVICE_KEY)
  expect(
    loginReq!.headers['x-trusted-client-ip'],
    '没有 XFF 时不得带 x-trusted-client-ip',
  ).toBeUndefined()
})

// ─── 续期与取当前用户不带服务密钥 ─────────────────────────────────────────────

test('认证请求来源限流 / 续期与取当前用户不带服务密钥', async ({ page, stub }) => {
  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!', nickname: 'alice' })
  // Expired access token + valid refresh → proxy will call refresh then me.
  const tokens = stub.mintTokens('alice@example.com', { accessSec: -60, refreshSec: 86400 })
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

  // Provide XFF so that if the code mistakenly forwarded it, we would see it.
  await page.setExtraHTTPHeaders({ 'X-Forwarded-For': '198.51.100.9, 203.0.113.7' })

  await page.goto('/account')
  await expect(page.locator('main')).toContainText('alice')

  const refreshReqs = stub.requests.filter((r) => r.op === 'refresh')
  const meReqs = stub.requests.filter((r) => r.op === 'me')

  expect(refreshReqs.length, 'at least one refresh request expected').toBeGreaterThan(0)
  expect(meReqs.length, 'at least one me request expected').toBeGreaterThan(0)

  for (const req of [...refreshReqs, ...meReqs]) {
    expect(req.headers['x-service-key'], `${req.op}: must not carry x-service-key`).toBeUndefined()
    expect(
      req.headers['x-trusted-client-ip'],
      `${req.op}: must not carry x-trusted-client-ip`,
    ).toBeUndefined()
  }
})
