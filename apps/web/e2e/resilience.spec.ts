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
