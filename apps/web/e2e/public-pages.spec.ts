/**
 * e2e tests for the public pages: HTTPS headers, health check, removed account
 * addresses and independence from login cookies
 * (integration-curryxu, site-deployment).
 */
import { test, expect } from '@playwright/test'
import { expectSamePage } from './same-page'

const OLD_PATHS = [
  '/login',
  '/register',
  '/forgot-password',
  '/account',
  '/legal/terms',
  '/legal/privacy',
]

// ─── 站点经 HTTPS 提供服务 ─────────────────────────────────────────────────────

test('站点经 HTTPS 提供服务 / 响应带 HSTS 头', async ({ request }) => {
  const res = await request.get('/')
  expect(res.headers()['strict-transport-security']).toBe('max-age=31536000')
})

// ─── 站点提供自足的健康检查 ────────────────────────────────────────────────────

test('站点提供自足的健康检查 / GET /healthz 返回 200 且 no-store', async ({ request }) => {
  const res = await request.get('/healthz')
  expect(res.status()).toBe(200)
  expect(res.headers()['cache-control']).toBe('no-store')
})

// ─── 旧账号地址不存在 ──────────────────────────────────────────────────────────

test('旧账号地址不存在 / 六个旧地址都返回 404', async ({ request }) => {
  for (const path of OLD_PATHS) {
    const res = await request.get(path, { maxRedirects: 0 })
    expect.soft(res.status(), path).toBe(404)
    expect.soft(res.headers()['location'], path).toBeUndefined()
  }
})

test('旧账号地址不存在 / 带查询参数、POST 与尾斜杠', async ({ request }) => {
  const withQuery = await request.get('/login?next=%2Faccount', { maxRedirects: 0 })
  expect(withQuery.status()).toBe(404)
  expect(withQuery.headers()['location']).toBeUndefined()

  const posted = await request.post('/login', { maxRedirects: 0 })
  expect(posted.status()).toBeGreaterThanOrEqual(400)
  expect(posted.headers()['set-cookie']).toBeUndefined()

  const trailingSlash = await request.get('/login/')
  expect(trailingSlash.status()).toBe(404)
})

test('旧账号地址不存在 / 带着旧登录 Cookie 访问', async ({ request }) => {
  const res = await request.get('/account', {
    headers: { Cookie: 'cx_access_token=x; cx_refresh_token=y' },
    maxRedirects: 0,
  })
  expect(res.status()).toBe(404)
  expect(res.headers()['set-cookie']).toBeUndefined()
})

// ─── 公开页面不依赖登录状态 ────────────────────────────────────────────────────

test('公开页面不依赖登录状态 / 带登录 Cookie 的请求得到相同页面', async ({ request }) => {
  const anonymous = await request.get('/')
  const withCookie = await request.get('/', { headers: { Cookie: 'cx_access=anything' } })

  expect(anonymous.status()).toBe(200)
  expect(withCookie.status()).toBe(200)
  expectSamePage(await withCookie.text(), await anonymous.text())
  expect(anonymous.headers()['set-cookie']).toBeUndefined()
  expect(withCookie.headers()['set-cookie']).toBeUndefined()
})

test('公开页面不依赖登录状态 / 账号服务不可达时首页照常', async ({ request }) => {
  // Why: webServer runs with no auth configuration at all, so a 200 proves the page needs none.
  const res = await request.get('/')
  expect(res.status()).toBe(200)
})

test('公开页面不依赖登录状态 / 点语言按钮只写一个 Cookie', async ({ page, context }) => {
  await page.goto('/')
  expect(await context.cookies()).toEqual([])
  await page.waitForLoadState('networkidle')
  await page.getByRole('button', { name: 'English' }).click()
  await expect(page.getByRole('button', { name: '中文' })).toBeVisible()
  expect((await context.cookies()).map((cookie) => cookie.name)).toEqual(['blog_lang'])
})
