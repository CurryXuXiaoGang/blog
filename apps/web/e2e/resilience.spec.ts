/**
 * e2e tests for auth-service resilience (认证服务异常时的表现).
 *
 * Uses e2e/support/stub.ts which starts a worker-scoped auth stub on port 4101
 * and resets it before each test.
 */
import { test, expect } from './support/stub'
import type { StubOp } from '../src/testing/auth-stub/state'

// All stub operations — used to simulate total auth-service outage.
const ALL_OPS: StubOp[] = [
  'sendCode',
  'register',
  'login',
  'refresh',
  'me',
  'legalVersion',
  'legalTerms',
  'legalPrivacy',
  'agree',
]

// ─── 公开页面不受影响 ─────────────────────────────────────────────────────────

test('认证服务异常时的表现 / 公开页面不受影响', async ({ request, stub }) => {
  // Capture homepage content while auth service is healthy.
  const normalResponse = await request.get('/')
  expect(normalResponse.status()).toBe(200)
  const normalBody = await normalResponse.text()

  // Simulate total auth-service outage.
  for (const op of ALL_OPS) {
    stub.failAll(op, { network: true })
  }

  // Homepage must still return 200 with verbatim-identical content.
  const faultResponse = await request.get('/')
  expect(faultResponse.status()).toBe(200)
  expect(await faultResponse.text()).toBe(normalBody)
})

// ─── 认证服务无响应时超时 ─────────────────────────────────────────────────────

test('认证服务异常时的表现 / 认证服务无响应时超时', async ({ page, stub }) => {
  // Why 40 s: navigation + 15 s server timeout + render + assertion overhead.
  test.setTimeout(40000)

  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!' })
  // Stub delays every login response by 20 s; the client must abort after 15 s.
  stub.failAll('login', { delayMs: 20000 })

  await page.goto('/login')
  await page.getByLabel('邮箱').fill('alice@example.com')
  await page.getByLabel('密码').fill('Abc12345!')

  const t0 = performance.now()
  await page.getByRole('button', { name: '登录' }).click()

  // Wait up to 20 s for the timeout-triggered error message.
  await expect(page.locator('main').getByRole('alert')).toContainText(
    '服务暂时不可用，请稍后重试',
    { timeout: 20000 },
  )

  const elapsed = performance.now() - t0
  expect(elapsed, `超时耗时应在 15–17 秒，实际 ${elapsed.toFixed(0)} ms`).toBeGreaterThanOrEqual(
    15000,
  )
  expect(elapsed, `超时耗时应在 15–17 秒，实际 ${elapsed.toFixed(0)} ms`).toBeLessThanOrEqual(17000)
})

// ─── 重置时认证服务返回服务端错误 ────────────────────────────────────────────

test('认证服务异常时的表现 / 重置时认证服务返回服务端错误', async ({ page, stub }) => {
  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!' })
  // Pre-issue the code so the second (un-faulted) attempt can succeed.
  stub.issueCode('alice@example.com', '123456', 'reset_password')
  // First resetPassword call returns 500; failNext clears after one use.
  stub.failNext('resetPassword', { status: 500 })

  await page.goto('/forgot-password')
  await page.getByLabel('邮箱', { exact: true }).fill('alice@example.com')
  await page.getByLabel('验证码', { exact: true }).fill('123456')
  await page.getByLabel('新密码', { exact: true }).fill('Newpass123')
  await page.getByRole('button', { name: '重置密码' }).click()

  // Error appears directly above the submit button — exactly one alert at a time.
  const alert = page.locator('main').getByRole('alert')
  await expect(alert).toHaveCount(1)
  await expect(alert).toContainText('服务暂时不可用，请稍后重试')

  // All inputs preserved.
  await expect(page.getByLabel('邮箱', { exact: true })).toHaveValue('alice@example.com')
  await expect(page.getByLabel('验证码', { exact: true })).toHaveValue('123456')
  await expect(page.getByLabel('新密码', { exact: true })).toHaveValue('Newpass123')

  // Address unchanged.
  await expect(page).toHaveURL('/forgot-password')

  // Re-clicking sends another request (second attempt has no fault → succeeds).
  await page.getByRole('button', { name: '重置密码' }).click()
  await expect(page).toHaveURL(/\/login\?reset=1/)

  const resetReqs = stub.requests.filter((r) => r.op === 'resetPassword')
  expect(resetReqs, 'second click sends another resetPassword request').toHaveLength(2)
})

// ─── 发送重置验证码时认证服务不可达 ──────────────────────────────────────────

test('认证服务异常时的表现 / 发送重置验证码时认证服务不可达', async ({ page, stub }) => {
  stub.failNext('sendCode', { network: true })

  await page.goto('/forgot-password')
  await page.getByLabel('邮箱', { exact: true }).fill('alice@example.com')
  await page.getByRole('button', { name: '获取验证码' }).click()

  // Error appears directly below the code row (the sendCode prompt slot) — exactly one alert.
  const alert = page.locator('main').getByRole('alert')
  await expect(alert).toHaveCount(1)
  await expect(alert).toContainText('服务暂时不可用，请稍后重试')

  // Email preserved.
  await expect(page.getByLabel('邮箱', { exact: true })).toHaveValue('alice@example.com')
  // Button did not enter cooldown — text still shows 获取验证码 and is clickable.
  await expect(page.getByRole('button', { name: '获取验证码' })).not.toBeDisabled()
})
