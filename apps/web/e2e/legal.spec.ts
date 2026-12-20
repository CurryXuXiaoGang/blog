/**
 * e2e tests for legal pages (/legal/terms, /legal/privacy) and the 503 service-unavailable page.
 *
 * Uses e2e/support/stub.ts which starts a worker-scoped auth stub on port 4101
 * and resets it before each test.
 */
import { test, expect } from './support/stub'

const TERMS_PATH = '/legal/terms'
const REGISTER_PATH = '/register'

// ─── 从注册页打开协议 ─────────────────────────────────────────────────────
test('协议页面 / 从注册页打开协议', async ({ page, stub }) => {
  stub.setLegal({
    version: '2026-12-03',
    terms: '<h2>第一章</h2><p>协议正文第一章内容</p>',
    privacy: '<p>隐私政策正文</p>',
  })

  await page.goto(REGISTER_PATH)

  // Fill the email field so we can verify the register page is not affected
  await page.getByLabel('邮箱').fill('alice@example.com')

  // Click 《用户协议》 which has target="_blank" — wait for the new tab
  const [termsPage] = await Promise.all([
    page.context().waitForEvent('page'),
    page.getByText('《用户协议》').click(),
  ])

  await termsPage.waitForLoadState('domcontentloaded')
  await expect(termsPage).toHaveURL(TERMS_PATH)

  // Version and content are shown
  await expect(termsPage.getByText(/2026-12-03/)).toBeVisible()
  await expect(termsPage.getByText(/协议正文第一章内容/)).toBeVisible()

  // Register page inputs are preserved
  await expect(page.getByLabel('邮箱')).toHaveValue('alice@example.com')
})

// ─── 正文含脚本时被移除 ───────────────────────────────────────────────────
test('协议页面 / 正文含脚本时被移除', async ({ page, stub }) => {
  stub.setLegal({
    version: '2026-12-03',
    terms: '<script>window.__pwned = true</script><p>普通段落</p>',
    privacy: '<p>Privacy</p>',
  })

  await page.goto(TERMS_PATH)

  // Script must not have executed
  const pwned = await page.evaluate(() => (window as Window & { __pwned?: boolean }).__pwned)
  expect(pwned).toBeUndefined()

  // Page text must not contain the script payload
  const bodyText = await page.locator('body').innerText()
  expect(bodyText).not.toContain('__pwned')

  // Normal paragraph is visible
  await expect(page.getByText('普通段落')).toBeVisible()
})

// ─── 协议内容无法加载（503 拦截层判定）────────────────────────────────────
test('协议页面 / 协议内容无法加载', async ({ page, stub }) => {
  // All legalTerms requests fail with a network error so the proxy returns 503
  stub.failAll('legalTerms', { network: true })

  const response = await page.goto(TERMS_PATH)

  // HTTP status must be 503
  expect(response?.status()).toBe(503)

  // Page shows the unavailability message (service-unavailable page via proxy rewrite)
  await expect(
    page.locator('main').getByText(/服务暂时不可用，请稍后重试|协议内容暂时无法加载，请稍后重试/),
  ).toBeVisible()

  // A retry link is present
  await expect(page.locator('main').getByRole('link', { name: '重试' })).toBeVisible()

  // Browser URL stays /legal/terms (rewrite not redirect)
  await expect(page).toHaveURL(TERMS_PATH)
})

// ─── 320 px 表格不引起横向滚动 ───────────────────────────────────────────
test('协议页面 / 320px 宽度下表格在自己的容器内滚动，页面没有横向滚动条', async ({
  page,
  stub,
}) => {
  stub.setLegal({
    version: '2026-12-03',
    terms:
      '<table><thead><tr><th>列一</th><th>列二</th><th>列三</th><th>列四</th><th>列五</th></tr></thead>' +
      '<tbody><tr><td>内容</td><td>内容</td><td>内容</td><td>内容</td><td>内容</td></tr></tbody></table>',
    privacy: '<p>Privacy</p>',
  })

  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto(TERMS_PATH)

  // The page body must not overflow horizontally
  const hasHorizontalOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  )
  expect(hasHorizontalOverflow).toBe(false)
})
