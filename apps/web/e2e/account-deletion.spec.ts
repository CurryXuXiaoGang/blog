/**
 * e2e tests for the account deletion happy path (注销主路径).
 *
 * Uses e2e/support/stub.ts which starts a worker-scoped auth stub on port 4101
 * and resets it before each test.
 *
 * Failure branches (500 / network / 401 / no session) are NOT covered here —
 * see Task 7 / Task 8.
 */
import { test, expect } from './support/stub'
import { loginAs, makeSessionCookies } from './support/session'

const ACCOUNT_PATH = '/account'
const LOGIN_PATH = '/login'
const SUCCESS_PATH = '/?notice=account-deleted'

// ─── 账号页提供注销入口并要求二次确认 / 点击入口后出现确认说明 ─────────────────

test('账号页提供注销入口并要求二次确认 / 点击入口后出现确认说明', async ({ page, stub }) => {
  await loginAs(page, stub)
  await page.goto(ACCOUNT_PATH)

  await page.getByRole('button', { name: '注销账号' }).click()

  await expect(page.getByRole('heading', { name: '确认注销账号' })).toBeVisible()
  await expect(
    page.getByText(
      '这会同时注销你在「我的秘书」的账号。注销后账号立即停用，聊天记录、任务和日历数据将被清除，此操作不可逆。充值订单和点数流水会匿名保留。',
    ),
  ).toBeVisible()
  await expect(page.getByRole('button', { name: '取消' })).toBeVisible()
  await expect(page.getByRole('button', { name: '确认注销' })).toBeVisible()

  // No delete request must have been sent yet
  expect(stub.requests.filter((r) => r.op === 'deleteAccount')).toHaveLength(0)
})

// ─── 账号页提供注销入口并要求二次确认 / 取消后不注销 ─────────────────────────

test('账号页提供注销入口并要求二次确认 / 取消后不注销', async ({ page, stub }) => {
  await loginAs(page, stub)
  await page.goto(ACCOUNT_PATH)

  await page.getByRole('button', { name: '注销账号' }).click()
  await expect(page.getByRole('heading', { name: '确认注销账号' })).toBeVisible()

  await page.getByRole('button', { name: '取消' }).click()

  await expect(page.getByRole('button', { name: '注销账号' })).toBeVisible()
  await expect(page.getByRole('heading', { name: '确认注销账号' })).not.toBeVisible()
  expect(stub.requests.filter((r) => r.op === 'deleteAccount')).toHaveLength(0)

  // Reload: nickname must still be shown
  await page.goto(ACCOUNT_PATH)
  await expect(page.locator('main')).toContainText('alice')
})

// ─── 账号页提供注销入口并要求二次确认 / 访客看不到注销入口 ───────────────────

test('账号页提供注销入口并要求二次确认 / 访客看不到注销入口', async ({ page }) => {
  await page.goto(ACCOUNT_PATH)
  await expect(page).toHaveURL(`${LOGIN_PATH}?next=%2Faccount`)
  await expect(page.getByRole('button', { name: '注销账号' })).not.toBeVisible()
})

// ─── 确认后注销账号并结束登录态 / 注销成功 ───────────────────────────────────

test('确认后注销账号并结束登录态 / 注销成功', async ({ page, stub }) => {
  await loginAs(page, stub)
  // Capture access token before navigation — it won't change because TTL is 3600 s.
  const contextCookies = await page.context().cookies()
  const accessToken = contextCookies.find((c) => c.name === 'cx_access_token')?.value ?? ''
  expect(accessToken, 'access token cookie must be present').not.toBe('')

  await page.goto(ACCOUNT_PATH)
  await page.getByRole('button', { name: '注销账号' }).click()
  await page.getByRole('button', { name: '确认注销' }).click()

  await expect(page).toHaveURL(SUCCESS_PATH)
  // Filter the success notice alert specifically — Next.js also renders a live-region alert
  // for the route announcer, which would cause a strict-mode violation without the filter.
  await expect(
    page.getByRole('alert').filter({ hasText: '账号已注销，「我的秘书」账号也已一并注销。' }),
  ).toBeVisible()

  // Both session cookies must be cleared
  const afterCookies = await page.context().cookies()
  expect(afterCookies.find((c) => c.name === 'cx_access_token')).toBeUndefined()
  expect(afterCookies.find((c) => c.name === 'cx_refresh_token')).toBeUndefined()

  // Exactly one deleteAccount request, carrying the access token
  const deleteReqs = stub.requests.filter((r) => r.op === 'deleteAccount')
  expect(deleteReqs).toHaveLength(1)
  expect(deleteReqs[0]!.headers['authorization']).toBe(`Bearer ${accessToken}`)

  // /account must redirect to login
  await page.goto(ACCOUNT_PATH)
  await expect(page).toHaveURL(`${LOGIN_PATH}?next=%2Faccount`)

  // Reload the success notice URL — notice must still be there, no extra delete requests
  await page.goto(SUCCESS_PATH)
  await expect(
    page.getByRole('alert').filter({ hasText: '账号已注销，「我的秘书」账号也已一并注销。' }),
  ).toBeVisible()
  expect(stub.requests.filter((r) => r.op === 'deleteAccount')).toHaveLength(1)
})

// ─── 确认后注销账号并结束登录态 / 注销只影响当事人 ───────────────────────────

test('确认后注销账号并结束登录态 / 注销只影响当事人', async ({ page, stub }) => {
  // Seed bob independently and mint a token for him
  stub.seedUser({ email: 'bob@example.com', password: 'Abc12345!', nickname: 'bob' })
  const bobTokens = stub.mintTokens('bob@example.com', { accessSec: 3600, refreshSec: 86400 })

  // Log in as alice and perform deletion
  await loginAs(page, stub)
  await page.goto(ACCOUNT_PATH)
  await page.getByRole('button', { name: '注销账号' }).click()
  await page.getByRole('button', { name: '确认注销' }).click()
  await expect(page).toHaveURL(SUCCESS_PATH)

  // Bob's token must still be accepted by the stub
  const resp = await page.context().request.fetch(`${stub.baseUrl}/users/me`, {
    headers: { Authorization: `Bearer ${bobTokens.accessToken}` },
  })
  expect(resp.status()).toBe(200)
})

// ─── 确认后注销账号并结束登录态 / 访问令牌过期时先续期再注销 ─────────────────

test('确认后注销账号并结束登录态 / 访问令牌过期时先续期再注销', async ({ page, stub }) => {
  await loginAs(page, stub)
  await page.goto(ACCOUNT_PATH)

  // Open the confirmation panel, then overwrite cookies with an expired access token
  await page.getByRole('button', { name: '注销账号' }).click()
  await expect(page.getByRole('heading', { name: '确认注销账号' })).toBeVisible()

  const expiredTokens = stub.mintTokens('alice@example.com', { accessSec: -100, refreshSec: 86400 })
  await page
    .context()
    .addCookies(makeSessionCookies(expiredTokens.accessToken, expiredTokens.refreshToken))

  await page.getByRole('button', { name: '确认注销' }).click()
  await expect(page).toHaveURL(SUCCESS_PATH)

  // A refresh must precede deleteAccount in the request log
  const refreshIdx = stub.requests.findIndex((r) => r.op === 'refresh')
  const deleteIdx = stub.requests.findIndex((r) => r.op === 'deleteAccount')
  expect(refreshIdx, 'refresh must have been recorded').toBeGreaterThanOrEqual(0)
  expect(deleteIdx, 'deleteAccount must have been recorded').toBeGreaterThanOrEqual(0)
  expect(refreshIdx, 'refresh must precede deleteAccount').toBeLessThan(deleteIdx)

  // The delete request must carry the renewed token, not the expired one
  const deleteReq = stub.requests[deleteIdx]!
  expect(deleteReq.headers['authorization']).not.toBe(`Bearer ${expiredTokens.accessToken}`)
})

// ─── 确认後注销账号并结束登录态 / 连续点击只发一次注销请求 ───────────────────

test('确认后注销账号并结束登录态 / 连续点击只发一次注销请求', async ({ page, stub }) => {
  await loginAs(page, stub)
  await page.goto(ACCOUNT_PATH)
  await page.getByRole('button', { name: '注销账号' }).click()

  // Delay the stub response by 1 s so the second click arrives during the first request
  stub.delayNext('deleteAccount', 1000)
  await page.getByRole('button', { name: '确认注销' }).dblclick()

  await expect(page).toHaveURL(SUCCESS_PATH)
  expect(stub.requests.filter((r) => r.op === 'deleteAccount')).toHaveLength(1)
})

// ─── 确认后注销账号并结束登录态 / 注销请求不带服务密钥与来源地址 ─────────────

test('确认后注销账号并结束登录态 / 注销请求不带服务密钥与来源地址', async ({ page, stub }) => {
  // Add a forwarded-for header so the proxy would have an IP to forward if the code
  // incorrectly forwarded it.
  await page.setExtraHTTPHeaders({ 'X-Forwarded-For': '203.0.113.7' })

  await loginAs(page, stub)
  await page.goto(ACCOUNT_PATH)
  await page.getByRole('button', { name: '注销账号' }).click()
  await page.getByRole('button', { name: '确认注销' }).click()
  await expect(page).toHaveURL(SUCCESS_PATH)

  const deleteReq = stub.requests.find((r) => r.op === 'deleteAccount')
  expect(deleteReq, 'deleteAccount request must be recorded').toBeDefined()
  expect(deleteReq!.headers['x-service-key'], 'must not carry x-service-key').toBeUndefined()
  expect(
    deleteReq!.headers['x-trusted-client-ip'],
    'must not carry x-trusted-client-ip',
  ).toBeUndefined()
})
