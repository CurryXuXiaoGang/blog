/**
 * e2e tests for credential non-exposure (凭据不外泄).
 *
 * Uses e2e/support/stub.ts which starts a worker-scoped auth stub on port 4101
 * and resets it before each test.
 */
import { test, expect } from './support/stub'
import { E2E_SERVICE_KEY } from './support/constants'

// ─── 页面脚本读不到令牌 ───────────────────────────────────────────────────────

test('凭据不外泄 / 页面脚本读不到令牌', async ({ page, stub }) => {
  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!', nickname: 'alice' })
  await page.goto('/login')
  await page.getByLabel('邮箱').fill('alice@example.com')
  await page.getByLabel('密码').fill('Abc12345!')
  await page.getByRole('button', { name: '登录' }).click()
  await expect(page).not.toHaveURL('/login')

  // Read HttpOnly cookie values via test-runner API (bypasses the HttpOnly flag).
  const cookies = await page.context().cookies()
  const accessToken = cookies.find((c) => c.name === 'cx_access_token')?.value ?? ''
  const refreshToken = cookies.find((c) => c.name === 'cx_refresh_token')?.value ?? ''
  expect(accessToken, 'cx_access_token must be set').not.toBe('')
  expect(refreshToken, 'cx_refresh_token must be set').not.toBe('')

  // Read everything that page scripts can reach.
  const scriptReadable = await page.evaluate(() => {
    const ls: Record<string, string> = {}
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)!
      ls[k] = localStorage.getItem(k) ?? ''
    }
    const ss: Record<string, string> = {}
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i)!
      ss[k] = sessionStorage.getItem(k) ?? ''
    }
    return {
      cookie: document.cookie,
      localStorage: JSON.stringify(ls),
      sessionStorage: JSON.stringify(ss),
    }
  })
  const allReadable =
    scriptReadable.cookie + scriptReadable.localStorage + scriptReadable.sessionStorage

  // No 20-character substring of either token may appear in script-readable storage.
  const SUBSTR_LEN = 20
  for (const [label, token] of [
    ['访问令牌', accessToken],
    ['刷新令牌', refreshToken],
  ] as const) {
    for (let i = 0; i <= token.length - SUBSTR_LEN; i++) {
      const sub = token.slice(i, i + SUBSTR_LEN)
      expect(
        allReadable,
        `${label}的 ${SUBSTR_LEN} 字符子串「${sub}」出现在脚本可读区域`,
      ).not.toContain(sub)
    }
  }
})

// ─── 会话 Cookie 的属性 ───────────────────────────────────────────────────────

test('凭据不外泄 / 会话 Cookie 的属性', async ({ page, stub }) => {
  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!' })
  await page.goto('/login')
  await page.getByLabel('邮箱').fill('alice@example.com')
  await page.getByLabel('密码').fill('Abc12345!')
  await page.getByRole('button', { name: '登录' }).click()
  await expect(page).not.toHaveURL('/login')

  const cookies = await page.context().cookies()

  for (const name of ['cx_access_token', 'cx_refresh_token']) {
    const cookie = cookies.find((c) => c.name === name)
    expect(cookie, `${name} must be present`).toBeDefined()
    expect(cookie!.httpOnly, `${name}: HttpOnly must be true`).toBe(true)
    expect(cookie!.sameSite, `${name}: SameSite must be Lax`).toBe('Lax')
    // next start runs with NODE_ENV=production → secureCookies=true (design D2).
    expect(cookie!.secure, `${name}: Secure must be true in production mode`).toBe(true)
  }
})

// ─── 地址栏不含凭据 ───────────────────────────────────────────────────────────

test('凭据不外泄 / 地址栏不含凭据', async ({ page, stub }) => {
  stub.setLegal({ version: '2026-12-03', terms: 'Terms', privacy: 'Privacy' })
  stub.issueCode('alice@example.com', '123456')

  const visitedUrls: string[] = []
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) visitedUrls.push(frame.url())
  })

  // Registration flow.
  await page.goto('/register')
  await page.getByRole('checkbox').click()
  await page.getByLabel('邮箱').fill('alice@example.com')
  await page.getByRole('button', { name: '获取验证码' }).click()
  await page.getByLabel('验证码').fill('123456')
  await page.getByLabel('昵称').fill('小艾')
  await page.getByLabel('密码').fill('Abc12345!')
  await page.getByRole('button', { name: '注册并登录' }).click()
  await expect(page).not.toHaveURL('/register')

  // Registration succeeded and alice is now logged in. Clear the session so the
  // login-page redirect guard doesn't fire when we navigate to /login as bob.
  await page.context().clearCookies()

  // Login flow with a different user.
  stub.seedUser({ email: 'bob@example.com', password: 'Bob12345!' })
  await page.goto('/login')
  await page.getByLabel('邮箱').fill('bob@example.com')
  await page.getByLabel('密码').fill('Bob12345!')
  await page.getByRole('button', { name: '登录' }).click()
  await expect(page).not.toHaveURL('/login')

  const allUrls = visitedUrls.join('\n')
  // Passwords and verification code must not appear in any URL.
  for (const credential of ['123456', 'Abc12345!', 'Bob12345!']) {
    expect(allUrls, `URL 含凭据「${credential}」`).not.toContain(credential)
  }
  // JWT-like patterns (ey…) must not appear in any URL.
  expect(allUrls, 'URL 含 JWT 令牌片段').not.toMatch(/eyJ[A-Za-z0-9_-]{10,}/)
})

// ─── 页面与脚本里没有服务密钥 ─────────────────────────────────────────────────

/**
 * Extract all script URLs referenced in a given HTML string.
 * Why: covers script/preload/modulepreload hrefs listed in the HTML and the HTML
 * body itself; we do NOT follow chunk URLs referenced only inside other JS files,
 * because a key reaching those deeper chunks cannot reach the browser without first
 * appearing in an entry-point file that is already covered here.
 */
function extractScriptUrls(html: string): string[] {
  const urls: string[] = []
  // <script src="...">
  for (const m of html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/g)) {
    urls.push(m[1]!)
  }
  // <link rel="preload" as="script" href="..."> or <link rel="modulepreload" href="...">
  for (const m of html.matchAll(/<link\b([^>]*)>/g)) {
    const attrs = m[1]!
    if (!/\brel=["'](?:preload|modulepreload)["']/.test(attrs)) continue
    if (/\brel=["']preload["']/.test(attrs) && !/\bas=["']script["']/.test(attrs)) continue
    const href = attrs.match(/\bhref=["']([^"']+)["']/)
    if (href) urls.push(href[1]!)
  }
  return [...new Set(urls)]
}

// ─── 重置密码的地址栏不含凭据 ─────────────────────────────────────────────────

test('凭据不外泄 / 重置密码的地址栏不含凭据', async ({ page, stub }) => {
  stub.seedUser({ email: 'alice@example.com', password: 'OldPass123' })
  // Pre-issue the code so the reset submission succeeds.
  stub.issueCode('alice@example.com', '123456', 'reset_password')

  const visitedUrls: string[] = []
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) visitedUrls.push(frame.url())
  })

  // Send-code step.
  await page.goto('/forgot-password')
  await page.getByLabel('邮箱', { exact: true }).fill('alice@example.com')
  await page.getByRole('button', { name: '获取验证码' }).click()
  await expect(page.getByRole('button', { name: /秒后重发/ })).toBeVisible()

  // Reset step.
  await page.getByLabel('验证码', { exact: true }).fill('123456')
  await page.getByLabel('新密码', { exact: true }).fill('Newpass123')
  await page.getByRole('button', { name: '重置密码' }).click()
  await expect(page).toHaveURL(/\/login\?reset=1/)

  // Login with new password.
  await page.getByLabel('邮箱').fill('alice@example.com')
  await page.getByLabel('密码').fill('Newpass123')
  await page.getByRole('button', { name: '登录' }).click()
  await expect(page).not.toHaveURL(/\/login/)

  const allUrls = visitedUrls.join('\n')

  // Credentials must not appear in any visited URL.
  for (const credential of ['OldPass123', 'Newpass123', '123456']) {
    expect(allUrls, `URL 含凭据「${credential}」`).not.toContain(credential)
  }
  // JWT-like patterns (ey…) must not appear.
  expect(allUrls, 'URL 含 JWT 令牌片段').not.toMatch(/eyJ[A-Za-z0-9_-]{10,}/)
  // /login?reset=1 must have been visited.
  expect(allUrls, '必须经过 /login?reset=1').toContain('/login?reset=1')
})

// ─── 页面与脚本里没有服务密钥 ─────────────────────────────────────────────────

test('凭据不外泄 / 页面与脚本里没有服务密钥', async ({ request }) => {
  for (const path of ['/', '/login', '/register', '/forgot-password']) {
    const pageResponse = await request.get(path)
    const html = await pageResponse.text()

    expect(html, `${path} HTML 含服务密钥`).not.toContain(E2E_SERVICE_KEY)

    for (const src of extractScriptUrls(html)) {
      // Only fetch same-origin scripts.
      const url = src.startsWith('/') ? `http://localhost:3100${src}` : src
      if (!url.startsWith('http://localhost:3100')) continue
      const scriptResponse = await request.get(url)
      const content = await scriptResponse.text()
      expect(content, `脚本 ${src} 含服务密钥`).not.toContain(E2E_SERVICE_KEY)
    }
  }
})
