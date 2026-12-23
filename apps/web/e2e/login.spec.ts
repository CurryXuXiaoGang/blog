/**
 * e2e tests for the login page.
 *
 * Uses e2e/support/stub.ts which starts a worker-scoped auth stub on port 4101
 * and resets it before each test.
 */
import { test, expect } from './support/stub'
import { E2E_SERVICE_KEY } from './support/constants'

const LOGIN_PATH = '/login'

// ─── FIRST CHECK: Chromium accepts Secure cookies on http://localhost ─────────
// next start runs with NODE_ENV=production → secureCookies=true → Set-Cookie: Secure
// Per spec §4.1.3.1, browsers MUST accept Secure cookies from "trustworthy origins".
// Chromium treats http://localhost as trustworthy (it is in its secure-context allowlist).
test('邮箱密码登录 / Chromium 在 http://localhost 接受 Secure 属性的 Cookie', async ({
  page,
  stub,
}) => {
  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!' })

  await page.goto(LOGIN_PATH)
  await page.getByLabel('邮箱').fill('alice@example.com')
  await page.getByLabel('密码').fill('Abc12345!')
  await page.getByRole('button', { name: '登录' }).click()

  // After successful login, Next.js redirects. Verify we ended up somewhere on the site.
  await expect(page).not.toHaveURL(LOGIN_PATH)

  // Verify that the access cookie was set (Secure flag accepted by Chromium on localhost)
  const cookies = await page.context().cookies()
  const accessCookie = cookies.find((c) => c.name === 'cx_access_token')
  expect(
    accessCookie,
    'cx_access_token cookie must be present — Chromium must accept Secure cookies on http://localhost',
  ).toBeDefined()
  expect(accessCookie?.secure, 'cookie must have Secure=true (production mode)').toBe(true)
})

// ─── 登录成功后访问账号页 ─────────────────────────────────────────────────────
test('登录成功: 登录后 /account 显示昵称「alice」', async ({ page, stub }) => {
  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!', nickname: 'alice' })
  await page.goto(LOGIN_PATH)
  await page.getByLabel('邮箱').fill('alice@example.com')
  await page.getByLabel('密码').fill('Abc12345!')
  await page.getByRole('button', { name: '登录' }).click()
  // Wait for login redirect to complete before navigating away (ensures session cookies are set).
  await expect(page).not.toHaveURL(LOGIN_PATH)
  await page.goto('/account')
  await expect(page.locator('main').getByText('alice')).toBeVisible()
})

// ─── 回到来源页 ───────────────────────────────────────────────────────────────
test('登录后的去向 / 回到来源页', async ({ page, stub }) => {
  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!' })
  await page.goto(`${LOGIN_PATH}?next=%2Faccount`)
  await page.getByLabel('邮箱').fill('alice@example.com')
  await page.getByLabel('密码').fill('Abc12345!')
  await page.getByRole('button', { name: '登录' }).click()
  await expect(page).toHaveURL('/account')
})

// ─── 站外地址被忽略 ──────────────────────────────────────────────────────────
test('登录后的去向 / 站外地址被忽略', async ({ page, stub }) => {
  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!' })
  await page.goto(`${LOGIN_PATH}?next=https%3A%2F%2Fevil.example%2F`)
  await page.getByLabel('邮箱').fill('alice@example.com')
  await page.getByLabel('密码').fill('Abc12345!')
  await page.getByRole('button', { name: '登录' }).click()

  // Should redirect to '/', staying on the same host
  await expect(page).toHaveURL('/')
  const url = new URL(page.url())
  expect(url.hostname).toBe('localhost')
})

// ─── 以双斜杠开头的地址被忽略 ───────────────────────────────────────────────
test('登录后的去向 / 以双斜杠开头的地址被忽略', async ({ page, stub }) => {
  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!' })
  // //evil.example gets URL-encoded as %2F%2Fevil.example
  await page.goto(`${LOGIN_PATH}?next=%2F%2Fevil.example`)
  await page.getByLabel('邮箱').fill('alice@example.com')
  await page.getByLabel('密码').fill('Abc12345!')
  await page.getByRole('button', { name: '登录' }).click()

  // Should redirect to '/' (double-slash sanitized)
  await expect(page).toHaveURL('/')
})

// ─── 转发访客来源地址 ────────────────────────────────────────────────────────
test('认证请求来源限流 / 转发访客自己的来源地址', async ({ page, stub }) => {
  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!' })

  // Inject X-Forwarded-For so the Next.js action sees the client IP
  await page.setExtraHTTPHeaders({ 'X-Forwarded-For': '198.51.100.9, 203.0.113.7' })
  await page.goto(LOGIN_PATH)
  await page.getByLabel('邮箱').fill('alice@example.com')
  await page.getByLabel('密码').fill('Abc12345!')
  await page.getByRole('button', { name: '登录' }).click()

  // Wait for redirect (login succeeded)
  await expect(page).not.toHaveURL(LOGIN_PATH)

  // Check the stub received the correct x-trusted-client-ip and x-service-key
  const loginReq = stub.requests.find((r) => r.op === 'login')
  expect(loginReq, '登录请求必须到达替身').toBeDefined()
  expect(loginReq!.headers['x-trusted-client-ip'], 'x-trusted-client-ip 应为 XFF 链尾部 IP').toBe(
    '203.0.113.7',
  )
  expect(loginReq!.headers['x-service-key'], 'x-service-key 应等于配置的测试密钥').toBe(
    E2E_SERVICE_KEY,
  )
})

// ─── 超出限额时的提示 ────────────────────────────────────────────────────────
test('认证请求来源限流 / 超出限额时的提示', async ({ page, stub }) => {
  stub.failNext('login', {
    status: 429,
    body: { statusCode: 429, message: 'ThrottlerException: Too Many Requests' },
  })

  await page.goto(LOGIN_PATH)
  await page.getByLabel('邮箱').fill('alice@example.com')
  await page.getByLabel('密码').fill('Abc12345!')
  await page.getByRole('button', { name: '登录' }).click()

  // Next.js injects a route-announcer <div role="alert" aria-live="assertive"> at the top level;
  // scope the assertion to the visible form alert inside <main> to avoid strict-mode violation.
  await expect(page.locator('main').getByRole('alert')).toContainText('操作太频繁，请稍后再试')
})

// ─── 已登录用户访问登录页 ─────────────────────────────────────────────────────
test('登录后的去向 / 已登录用户访问登录页', async ({ page, stub }) => {
  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!' })
  await page.goto(LOGIN_PATH)
  await page.getByLabel('邮箱').fill('alice@example.com')
  await page.getByLabel('密码').fill('Abc12345!')
  await page.getByRole('button', { name: '登录' }).click()
  // Wait for login redirect to complete
  await expect(page).not.toHaveURL(LOGIN_PATH)
  // Now navigate back to login page — should redirect away
  await page.goto(LOGIN_PATH)
  await expect(page).not.toHaveURL(LOGIN_PATH)
})

// ─── 已登录用户访问注册页 ────────────────────────────────────────────────────
test('登录后的去向 / 已登录用户访问注册页', async ({ page, stub }) => {
  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!' })
  await page.goto(LOGIN_PATH)
  await page.getByLabel('邮箱').fill('alice@example.com')
  await page.getByLabel('密码').fill('Abc12345!')
  await page.getByRole('button', { name: '登录' }).click()
  // Wait for login redirect to complete before navigating away (ensures session cookies are set)
  await expect(page).not.toHaveURL(LOGIN_PATH)
  await page.goto('/register')
  await expect(page).not.toHaveURL('/register')
})

// ─── 登录页与注册页互通 ───────────────────────────────────────────────────────
test('登录页与注册页互通 / 登录页有注册入口（无 next）', async ({ page, stub }) => {
  stub.reset()
  await page.goto(LOGIN_PATH)
  const link = page.getByRole('link', { name: '去注册' })
  await expect(link).toBeVisible()
  await expect(link).toHaveAttribute('href', '/register')
  // Click the link and confirm the browser navigates to /register (no next param)
  await link.click()
  await expect(page).toHaveURL('/register')
})

test('登录页与注册页互通 / 注册入口保留来源页', async ({ page, stub }) => {
  stub.setLegal({ version: '2026-12-03', terms: 'Terms', privacy: 'Privacy' })
  stub.issueCode('alice@example.com', '123456')

  await page.goto(`${LOGIN_PATH}?next=%2Faccount`)

  // Click 「去注册」 — URL must become /register?next=%2Faccount
  await page.getByRole('link', { name: '去注册' }).click()
  await expect(page).toHaveURL('/register?next=%2Faccount')

  // Complete registration with a password satisfying both stub and real-service rules
  await page.getByRole('checkbox').click()
  await page.getByLabel('邮箱').fill('alice@example.com')
  await page.getByLabel('验证码').fill('123456')
  await page.getByLabel('昵称').fill('小艾')
  await page.getByLabel('密码').fill('Abc12345!')
  await page.getByRole('button', { name: '注册并登录' }).click()

  // Registration succeeded → back to /account (the original next destination)
  await expect(page).toHaveURL('/account')
  await expect(page.locator('main').getByText('小艾')).toBeVisible()
})
