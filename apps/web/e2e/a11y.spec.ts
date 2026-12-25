/**
 * Requirement: 认证页面的外观与小屏表现
 * Scenarios: 浅色外观下的对比度, 深色外观下的对比度
 * Also proves: D13 (html lang="zh-CN"), D14 (single h1 per page)
 *
 * Uses e2e/support/stub.ts which starts a worker-scoped auth stub on port 4101
 * and resets it before each test.
 */
import AxeBuilder from '@axe-core/playwright'
import { test, expect } from './support/stub'
import { loginAs } from './support/session'
import type { Page } from '@playwright/test'

/**
 * Run axe on the current page and assert:
 * - 0 serious / critical violations
 * - color-contrast rule ran (was not excluded or skipped)
 */
async function assertAxe(page: Page, label: string): Promise<void> {
  const results = await new AxeBuilder({ page }).analyze()
  const bad = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
  if (bad.length > 0) {
    const detail = bad
      .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)
      .join('\n')
    throw new Error(`${label}: ${bad.length} serious/critical violation(s):\n${detail}`)
  }
  // color-contrast rule must appear in passes, violations, incomplete, or inapplicable
  const allRules: Array<{ id: string }> = [
    ...results.passes,
    ...results.violations,
    ...results.incomplete,
    ...results.inapplicable,
  ]
  expect(
    allRules.some((r) => r.id === 'color-contrast'),
    `${label}: color-contrast rule must have run`,
  ).toBe(true)
}

/** Assert standard page properties shared by both colour-scheme scenarios. */
async function assertPageProps(page: Page, expectedBg: string, label: string): Promise<void> {
  // Page background from the html element (set via var(--bg) in globals.css)
  await expect(page.locator('html'), `${label}: background-color`).toHaveCSS(
    'background-color',
    expectedBg,
  )
  // Language declaration
  const lang = await page.getAttribute('html', 'lang')
  expect(lang, `${label}: html lang must be zh-CN`).toBe('zh-CN')
  // Exactly one h1 per page
  await expect(page.locator('h1'), `${label}: must have exactly one h1`).toHaveCount(1)
}

const LIGHT_BG = 'rgb(247, 248, 248)' // --bg light: #F7F8F8
const DARK_BG = 'rgb(15, 16, 17)' // --bg dark: #0F1011

// ─── 浅色外观下的对比度 ──────────────────────────────────────────────────────

test.describe('认证页面的外观与小屏表现 / 浅色外观下的对比度', () => {
  test.use({ colorScheme: 'light' })

  test('/login', async ({ page }) => {
    await page.goto('/login')
    await assertPageProps(page, LIGHT_BG, '/login 浅色')
    await assertAxe(page, '/login 浅色')
  })

  test('/register', async ({ page, stub }) => {
    stub.setLegal({ version: '2026-12-03', terms: '<p>用户协议</p>', privacy: '<p>隐私政策</p>' })
    await page.goto('/register')
    await assertPageProps(page, LIGHT_BG, '/register 浅色')
    await assertAxe(page, '/register 浅色')
  })

  test('协议提示可被读屏读到 / 浅色外观下错误态的对比度', async ({ page, stub }) => {
    stub.setLegal({ version: '2026-12-03', terms: '<p>用户协议</p>', privacy: '<p>隐私政策</p>' })
    await page.goto('/register')
    await page.getByLabel('邮箱').fill('alice@example.com')
    await page.getByRole('button', { name: '获取验证码' }).click()
    await expect(page.locator('main').getByRole('alert')).toBeVisible()
    await assertAxe(page, '/register 未勾选提示 浅色')
  })

  test('/legal/terms（匿名）', async ({ page, stub }) => {
    stub.setLegal({
      version: '2026-12-03',
      terms: '<p>用户协议正文</p>',
      privacy: '<p>隐私政策</p>',
    })
    await page.goto('/legal/terms')
    await assertPageProps(page, LIGHT_BG, '/legal/terms 浅色')
    await assertAxe(page, '/legal/terms 浅色')
  })

  test('/account（已登录）', async ({ page, stub }) => {
    await loginAs(page, stub)
    await page.goto('/account')
    await assertPageProps(page, LIGHT_BG, '/account 浅色')
    await assertAxe(page, '/account 浅色')
  })

  test('/login 错误提示条', async ({ page, stub }) => {
    stub.failNext('login', { status: 401, body: { message: '邮箱或密码错误' } })
    await page.goto('/login')
    await page.getByLabel('邮箱').fill('alice@example.com')
    await page.getByLabel('密码').fill('Abc12345!')
    await page.getByRole('button', { name: '登录' }).click()
    // Wait for the error alert to appear before scanning
    await expect(page.locator('main').getByRole('alert')).toBeVisible()
    await assertAxe(page, '/login 错误提示条 浅色')
  })
})

// ─── 注销流程的可访问性与小屏表现 / 浅色外观下的对比度 ──────────────────────

test.describe('注销流程的可访问性与小屏表现 / 浅色外观下的对比度', () => {
  test.use({ colorScheme: 'light' })

  test('/account 注销确认与失败提示', async ({ page, stub }) => {
    await loginAs(page, stub)
    stub.failNext('deleteAccount', { status: 500 })
    await page.goto('/account')
    await page.getByRole('button', { name: '注销账号' }).click()
    await page.getByRole('button', { name: '确认注销' }).click()
    await expect(page.getByRole('alert').filter({ hasText: '注销失败，请稍后重试' })).toBeVisible()
    await assertPageProps(page, LIGHT_BG, '/account 注销确认与失败提示 浅色')
    await assertAxe(page, '/account 注销确认与失败提示 浅色')
  })
})

// ─── 深色外观下的对比度 ──────────────────────────────────────────────────────

test.describe('认证页面的外观与小屏表现 / 深色外观下的对比度', () => {
  test.use({ colorScheme: 'dark' })

  test('/login', async ({ page }) => {
    await page.goto('/login')
    await assertPageProps(page, DARK_BG, '/login 深色')
    await assertAxe(page, '/login 深色')
  })

  test('/register', async ({ page, stub }) => {
    stub.setLegal({ version: '2026-12-03', terms: '<p>用户协议</p>', privacy: '<p>隐私政策</p>' })
    await page.goto('/register')
    await assertPageProps(page, DARK_BG, '/register 深色')
    await assertAxe(page, '/register 深色')
  })

  test('协议提示可被读屏读到 / 深色外观下错误态的对比度', async ({ page, stub }) => {
    stub.setLegal({ version: '2026-12-03', terms: '<p>用户协议</p>', privacy: '<p>隐私政策</p>' })
    await page.goto('/register')
    await page.getByLabel('邮箱').fill('alice@example.com')
    await page.getByRole('button', { name: '获取验证码' }).click()
    await expect(page.locator('main').getByRole('alert')).toBeVisible()
    await assertAxe(page, '/register 未勾选提示 深色')
  })

  test('/legal/terms（匿名）', async ({ page, stub }) => {
    stub.setLegal({
      version: '2026-12-03',
      terms: '<p>用户协议正文</p>',
      privacy: '<p>隐私政策</p>',
    })
    await page.goto('/legal/terms')
    await assertPageProps(page, DARK_BG, '/legal/terms 深色')
    await assertAxe(page, '/legal/terms 深色')
  })

  test('/account（已登录）', async ({ page, stub }) => {
    await loginAs(page, stub)
    await page.goto('/account')
    await assertPageProps(page, DARK_BG, '/account 深色')
    await assertAxe(page, '/account 深色')
  })

  test('/login 错误提示条', async ({ page, stub }) => {
    stub.failNext('login', { status: 401, body: { message: '邮箱或密码错误' } })
    await page.goto('/login')
    await page.getByLabel('邮箱').fill('alice@example.com')
    await page.getByLabel('密码').fill('Abc12345!')
    await page.getByRole('button', { name: '登录' }).click()
    await expect(page.locator('main').getByRole('alert')).toBeVisible()
    await assertAxe(page, '/login 错误提示条 深色')
  })
})

// ─── 注销流程的可访问性与小屏表现 / 深色外观下的对比度 ──────────────────────

test.describe('注销流程的可访问性与小屏表现 / 深色外观下的对比度', () => {
  test.use({ colorScheme: 'dark' })

  test('/account 注销确认与失败提示', async ({ page, stub }) => {
    await loginAs(page, stub)
    stub.failNext('deleteAccount', { status: 500 })
    await page.goto('/account')
    await page.getByRole('button', { name: '注销账号' }).click()
    await page.getByRole('button', { name: '确认注销' }).click()
    await expect(page.getByRole('alert').filter({ hasText: '注销失败，请稍后重试' })).toBeVisible()
    await assertPageProps(page, DARK_BG, '/account 注销确认与失败提示 深色')
    await assertAxe(page, '/account 注销确认与失败提示 深色')
  })
})

// ─── 重置页的可访问性与外观 / 浅色外观下的对比度 ─────────────────────────────

test.describe('重置页的可访问性与外观 / 浅色外观下的对比度', () => {
  test.use({ colorScheme: 'light' })

  test('/forgot-password（带提示）', async ({ page, stub }) => {
    stub.failNext('sendCode', {
      status: 429,
      body: { statusCode: 429, message: '发送太频繁，请 40 秒后再试', retryAfterSeconds: 40 },
    })
    await page.goto('/forgot-password')
    await page.getByLabel('邮箱').fill('alice@example.com')
    await page.getByRole('button', { name: '获取验证码' }).click()
    await expect(page.locator('main').getByRole('alert')).toBeVisible()
    await assertPageProps(page, LIGHT_BG, '/forgot-password 浅色')
    await assertAxe(page, '/forgot-password 浅色')
  })

  test('/login?reset=1（重置成功提示在两种外观下的对比度）', async ({ page }) => {
    await page.goto('/login?reset=1')
    await expect(page.getByText('密码已重置，请用新密码登录')).toBeVisible()
    await assertAxe(page, '/login?reset=1 浅色')
  })
})

// ─── 重置页的可访问性与外观 / 深色外观下的对比度 ─────────────────────────────

test.describe('重置页的可访问性与外观 / 深色外观下的对比度', () => {
  test.use({ colorScheme: 'dark' })

  test('/forgot-password（带提示）', async ({ page, stub }) => {
    stub.failNext('sendCode', {
      status: 429,
      body: { statusCode: 429, message: '发送太频繁，请 40 秒后再试', retryAfterSeconds: 40 },
    })
    await page.goto('/forgot-password')
    await page.getByLabel('邮箱').fill('alice@example.com')
    await page.getByRole('button', { name: '获取验证码' }).click()
    await expect(page.locator('main').getByRole('alert')).toBeVisible()
    await assertPageProps(page, DARK_BG, '/forgot-password 深色')
    await assertAxe(page, '/forgot-password 深色')
  })

  test('/login?reset=1（重置成功提示在两种外观下的对比度）', async ({ page }) => {
    await page.goto('/login?reset=1')
    await expect(page.getByText('密码已重置，请用新密码登录')).toBeVisible()
    await assertAxe(page, '/login?reset=1 深色')
  })
})
