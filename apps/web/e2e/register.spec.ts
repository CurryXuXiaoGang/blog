/**
 * e2e tests for the register page.
 *
 * Uses e2e/support/stub.ts which starts a worker-scoped auth stub on port 4101
 * and resets it before each test.
 *
 * Tests that depend on /account (Task 7) are marked test.fixme until Task 7 is complete.
 * Tests that depend on /legal (Task 6) are marked test.fixme until Task 6 is complete.
 */
import { test, expect } from './support/stub'

const REGISTER_PATH = '/register'
const E2E_SERVICE_KEY = 'e2e-test-service-key-for-playwright-only-aaaa'

// ─── 注册成功并自动登录 ──────────────────────────────────────────────────────
test('邮箱验证码注册并自动登录 / 注册成功并自动登录', async ({ page, stub }) => {
  stub.setLegal({ version: '2026-12-03', terms: 'Terms', privacy: 'Privacy' })
  stub.issueCode('alice@example.com', '123456')

  await page.goto(REGISTER_PATH)
  await page.getByRole('checkbox').click()
  await page.getByLabel('邮箱').fill('alice@example.com')
  await page.getByLabel('验证码').fill('123456')
  await page.getByLabel('密码').fill('Abc12345!')
  await page.getByRole('button', { name: '注册并登录' }).click()

  // Should redirect to '/'
  await expect(page).toHaveURL('/')

  // Visiting /account shows nickname (Task 7 will un-fixme the account page part)
})

// ─── 注册成功后访问账号页显示昵称 ───────────────────────────────────────────
test('邮箱验证码注册并自动登录 / 注册成功后访问 /account 显示昵称「alice」', async ({
  page,
  stub,
}) => {
  stub.setLegal({ version: '2026-12-03', terms: 'Terms', privacy: 'Privacy' })
  stub.issueCode('alice@example.com', '123456')

  await page.goto(REGISTER_PATH)
  await page.getByRole('checkbox').click()
  await page.getByLabel('邮箱').fill('alice@example.com')
  await page.getByLabel('验证码').fill('123456')
  await page.getByLabel('密码').fill('Abc12345!')
  await page.getByRole('button', { name: '注册并登录' }).click()

  // Wait for registration redirect to complete before navigating away (ensures session cookies are set).
  await expect(page).not.toHaveURL(REGISTER_PATH)
  await page.goto('/account')
  await expect(page.locator('main').getByText('alice')).toBeVisible()
})

// ─── 验证码错误时不创建账号 ──────────────────────────────────────────────────
test('邮箱验证码注册并自动登录 / 验证码错误时不创建账号', async ({ page, stub }) => {
  stub.setLegal({ version: '2026-12-03', terms: 'Terms', privacy: 'Privacy' })
  // No issueCode — code will not match

  await page.goto(REGISTER_PATH)
  await page.getByRole('checkbox').click()
  await page.getByLabel('邮箱').fill('alice@example.com')
  await page.getByLabel('验证码').fill('000000')
  await page.getByLabel('密码').fill('Abc12345!')
  await page.getByRole('button', { name: '注册并登录' }).click()

  // Error is shown
  await expect(page.locator('main').getByRole('alert')).toContainText('验证码错误或已过期')

  // Inputs retain content
  await expect(page.getByLabel('邮箱')).toHaveValue('alice@example.com')
  await expect(page.getByLabel('验证码')).toHaveValue('000000')
  await expect(page.getByLabel('密码')).toHaveValue('Abc12345!')

  // Address still /register
  await expect(page).toHaveURL(REGISTER_PATH)
})

// ─── 验证码错误后 /account 引导到 /login ────────────────────────────────────
test('邮箱验证码注册并自动登录 / 验证码错误后访问 /account 被引导到 /login', async ({
  page,
  stub,
}) => {
  stub.setLegal({ version: '2026-12-03', terms: 'Terms', privacy: 'Privacy' })

  await page.goto(REGISTER_PATH)
  await page.getByRole('checkbox').click()
  await page.getByLabel('邮箱').fill('alice@example.com')
  await page.getByLabel('验证码').fill('000000')
  await page.getByLabel('密码').fill('Abc12345!')
  await page.getByRole('button', { name: '注册并登录' }).click()

  await page.goto('/account')
  await expect(page).toHaveURL('/login?next=%2Faccount')
})

// ─── 未勾选时请求验证码 ─────────────────────────────────────────────────────
test('注册须同意协议 / 未勾选时请求验证码', async ({ page }) => {
  await page.goto(REGISTER_PATH)
  await page.getByLabel('邮箱').fill('alice@example.com')
  await page.getByRole('button', { name: '获取验证码' }).click()

  await expect(page.locator('main')).toContainText('请先勾选同意《用户协议》和《隐私政策》')
})

// ─── 注册成功后记录协议版本 ──────────────────────────────────────────────────
test('注册须同意协议 / 注册成功后记录协议版本', async ({ page, stub }) => {
  stub.setLegal({ version: '2026-12-03', terms: 'Terms', privacy: 'Privacy' })
  stub.issueCode('alice@example.com', '123456')

  await page.goto(REGISTER_PATH)
  await page.getByRole('checkbox').click()
  await page.getByLabel('邮箱').fill('alice@example.com')
  await page.getByLabel('验证码').fill('123456')
  await page.getByLabel('密码').fill('Abc12345!')
  await page.getByRole('button', { name: '注册并登录' }).click()

  await expect(page).toHaveURL('/')

  const agreeReq = stub.requests.find((r) => r.op === 'agree')
  expect(agreeReq).toBeDefined()
  const body = agreeReq!.body as Record<string, unknown>
  expect(body['version']).toBe('2026-12-03')
})

// ─── 认证请求来源限流 ────────────────────────────────────────────────────────
test('认证请求来源限流 / 发送验证码与注册同样带上（端到端）', async ({ page, stub }) => {
  stub.setLegal({ version: '2026-12-03', terms: 'Terms', privacy: 'Privacy' })
  stub.issueCode('alice@example.com', '123456')

  // Inject X-Forwarded-For
  await page.setExtraHTTPHeaders({ 'X-Forwarded-For': '198.51.100.9, 203.0.113.7' })
  await page.goto(REGISTER_PATH)
  await page.getByRole('checkbox').click()
  await page.getByLabel('邮箱').fill('alice@example.com')

  // Click getCode to trigger sendCode
  await page.getByRole('button', { name: '获取验证码' }).click()
  await page.waitForTimeout(500)

  // Now fill and submit
  await page.getByLabel('验证码').fill('123456')
  await page.getByLabel('密码').fill('Abc12345!')
  await page.getByRole('button', { name: '注册并登录' }).click()

  await expect(page).toHaveURL('/')

  const sendCodeReq = stub.requests.find((r) => r.op === 'sendCode')
  expect(sendCodeReq).toBeDefined()
  expect(sendCodeReq!.headers['x-service-key']).toBe(E2E_SERVICE_KEY)
  expect(sendCodeReq!.headers['x-trusted-client-ip']).toBe('203.0.113.7')

  const registerReq = stub.requests.find((r) => r.op === 'register')
  expect(registerReq).toBeDefined()
  expect(registerReq!.headers['x-service-key']).toBe(E2E_SERVICE_KEY)
  expect(registerReq!.headers['x-trusted-client-ip']).toBe('203.0.113.7')
})

// ─── 已登录用户访问注册页 ────────────────────────────────────────────────────
test('登录后的去向 / 已登录用户访问注册页', async ({ page, stub }) => {
  // Log in first via the login page
  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!' })
  await page.goto('/login')
  await page.getByLabel('邮箱').fill('alice@example.com')
  await page.getByLabel('密码').fill('Abc12345!')
  await page.getByRole('button', { name: '登录' }).click()
  await expect(page).not.toHaveURL('/login')

  // Now visit /register — should redirect away
  await page.goto(REGISTER_PATH)
  await expect(page).not.toHaveURL(REGISTER_PATH)
  await expect(page).toHaveURL('/')
})
