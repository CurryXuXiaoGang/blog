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
import { makeSessionCookies } from './support/session'
import { E2E_SERVICE_KEY } from './support/constants'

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
  await page.getByLabel('昵称').fill('小艾')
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
  await page.context().addCookies(makeSessionCookies(tokens.accessToken, tokens.refreshToken))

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

// ─── 发送重置验证码与重置密码同样带上 ────────────────────────────────────────────

test('认证请求来源限流 / 发送重置验证码与重置密码同样带上', async ({ page, stub }) => {
  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!' })
  // Pre-issue the reset code so the submit step succeeds after sendCode.
  stub.issueCode('alice@example.com', '123456', 'reset_password')

  // Two-entry XFF: trusted proxy adds 203.0.113.7; visitor-supplied 198.51.100.9 is ignored.
  await page.setExtraHTTPHeaders({ 'X-Forwarded-For': '198.51.100.9, 203.0.113.7' })

  await page.goto('/forgot-password')
  await page.getByLabel('邮箱', { exact: true }).fill('alice@example.com')
  await page.getByRole('button', { name: '获取验证码' }).click()
  // Wait for sendCode to complete (cooldown button appears).
  await expect(page.getByRole('button', { name: /秒后重发/ })).toBeVisible()

  await page.getByLabel('验证码', { exact: true }).fill('123456')
  await page.getByLabel('新密码', { exact: true }).fill('Newpass123')
  await page.getByRole('button', { name: '重置密码' }).click()
  await expect(page).toHaveURL(/\/login\?reset=1/)

  // Both sendCode and resetPassword must carry the service key and the trusted client IP.
  for (const op of ['sendCode', 'resetPassword'] as const) {
    const req = stub.requests.find((r) => r.op === op)
    expect(req, `${op} request must reach the stub`).toBeDefined()
    expect(req!.headers['x-service-key'], `${op}: x-service-key`).toBe(E2E_SERVICE_KEY)
    expect(req!.headers['x-trusted-client-ip'], `${op}: x-trusted-client-ip`).toBe('203.0.113.7')
  }
})

// ─── 重置页发送验证码超出限额时的提示 ─────────────────────────────────────────

test('认证请求来源限流 / 重置页发送验证码超出限额时的提示', async ({ page, stub }) => {
  stub.failNext('sendCode', {
    status: 429,
    body: { statusCode: 429, message: 'ThrottlerException: Too Many Requests' },
  })

  await page.goto('/forgot-password')
  await page.getByLabel('邮箱', { exact: true }).fill('alice@example.com')
  await page.getByRole('button', { name: '获取验证码' }).click()

  // Error appears directly below the code row (the sendCode prompt slot).
  const alert = page.locator('main').getByRole('alert')
  await expect(alert).toHaveCount(1)
  await expect(alert).toContainText('操作太频繁，请稍后再试')

  // Email input preserved.
  await expect(page.getByLabel('邮箱', { exact: true })).toHaveValue('alice@example.com')
  // Button did not enter cooldown — can be clicked again.
  await expect(page.getByRole('button', { name: '获取验证码' })).not.toBeDisabled()
  // Address unchanged.
  await expect(page).toHaveURL('/forgot-password')
})

// ─── 重置页提交超出限额时的提示 ───────────────────────────────────────────────

test('认证请求来源限流 / 重置页提交超出限额时的提示', async ({ page, stub }) => {
  stub.failNext('resetPassword', {
    status: 429,
    body: { statusCode: 429, message: 'ThrottlerException: Too Many Requests' },
  })

  await page.goto('/forgot-password')
  await page.getByLabel('邮箱', { exact: true }).fill('alice@example.com')
  await page.getByLabel('验证码', { exact: true }).fill('123456')
  await page.getByLabel('新密码', { exact: true }).fill('Newpass123')
  await page.getByRole('button', { name: '重置密码' }).click()

  // Error appears directly above the submit button (the resetFailure prompt slot).
  const alert = page.locator('main').getByRole('alert')
  await expect(alert).toHaveCount(1)
  await expect(alert).toContainText('操作太频繁，请稍后再试')

  // All inputs preserved.
  await expect(page.getByLabel('邮箱', { exact: true })).toHaveValue('alice@example.com')
  await expect(page.getByLabel('验证码', { exact: true })).toHaveValue('123456')
  await expect(page.getByLabel('新密码', { exact: true })).toHaveValue('Newpass123')

  // Address unchanged.
  await expect(page).toHaveURL('/forgot-password')
  // Submit button re-enabled after the action returned.
  await expect(page.getByRole('button', { name: '重置密码' })).not.toBeDisabled()
})
