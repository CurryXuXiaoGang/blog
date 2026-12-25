/**
 * e2e tests for public-page invariance (账号入口与账号页 / 公开页面不随登录态变化).
 *
 * Uses e2e/support/stub.ts which starts a worker-scoped auth stub on port 4101
 * and resets it before each test.
 */
import { test, expect } from './support/stub'

// ─── 公开页面不随登录态变化 ───────────────────────────────────────────────────

// ─── 站点经 HTTPS 在公开域名提供服务 ───────────────────────────────────────────

test('站点经 HTTPS 在公开域名提供服务 / 响应带 HSTS 头', async ({ request }) => {
  const res = await request.get('/')
  const sts = res.headers()['strict-transport-security']
  expect(sts, 'Strict-Transport-Security header must be present').toBeDefined()
  expect(sts).toBe('max-age=31536000')
})

test('站点提供不依赖外部服务的健康检查 / GET /healthz 返回 200 且 no-store', async ({
  request,
}) => {
  const res = await request.get('/healthz')
  expect(res.status()).toBe(200)
  expect(res.headers()['cache-control']).toBe('no-store')
})

// ─── 公开页面不随登录态变化 ───────────────────────────────────────────────────

test('账号入口与账号页 / 公开页面不随登录态变化', async ({ request, stub }) => {
  // Anonymous request — no cookies.
  const anonResponse = await request.get('/')
  expect(anonResponse.status()).toBe(200)
  const anonBody = await anonResponse.text()
  const anonCC = anonResponse.headers()['cache-control'] ?? ''

  // Logged-in request — cookies set via header (bypasses the browser entirely).
  const tokens = stub.mintTokens('alice@example.com', { accessSec: 3600, refreshSec: 86400 })
  const loggedInResponse = await request.get('/', {
    headers: {
      Cookie: `cx_access_token=${tokens.accessToken}; cx_refresh_token=${tokens.refreshToken}`,
    },
  })
  expect(loggedInResponse.status()).toBe(200)
  const loggedInBody = await loggedInResponse.text()
  const loggedInCC = loggedInResponse.headers()['cache-control'] ?? ''

  // Response bodies must be byte-identical (homepage HTML must not vary with auth state).
  expect(loggedInBody, '已登录与匿名请求的响应正文必须逐字相同').toBe(anonBody)

  // Neither response must set a session cookie.
  expect(anonResponse.headers()['set-cookie'], '匿名响应不得有 Set-Cookie').toBeUndefined()
  expect(loggedInResponse.headers()['set-cookie'], '已登录响应不得有 Set-Cookie').toBeUndefined()

  // Cache-Control must not contain directives that prevent shared caching.
  expect(anonCC, '匿名响应 Cache-Control 不应含 private').not.toContain('private')
  expect(anonCC, '匿名响应 Cache-Control 不应含 no-store').not.toContain('no-store')
  expect(loggedInCC, '已登录响应 Cache-Control 不应含 private').not.toContain('private')
  expect(loggedInCC, '已登录响应 Cache-Control 不应含 no-store').not.toContain('no-store')
})
