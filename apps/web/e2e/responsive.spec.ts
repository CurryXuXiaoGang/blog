/**
 * Requirement: 认证页面的外观与小屏表现
 * Scenario: 320px 宽度下没有横向滚动条
 *
 * Uses e2e/support/stub.ts which starts a worker-scoped auth stub on port 4101
 * and resets it before each test.
 */
import { test, expect } from './support/stub'
import { loginAs } from './support/session'
import type { Page } from '@playwright/test'

/** Assert the page has no horizontal scrollbar at the current viewport. */
async function assertNoHorizontalScroll(page: Page, label: string): Promise<void> {
  const noOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
  )
  expect(noOverflow, `${label}: scrollWidth must be ≤ clientWidth`).toBe(true)
}

test.describe('认证页面的外观与小屏表现 / 320px 宽度下没有横向滚动条', () => {
  test.use({ viewport: { width: 320, height: 568 } })

  test('/login — 320px 无横向滚动', async ({ page }) => {
    await page.goto('/login')
    await assertNoHorizontalScroll(page, '/login 320px')
  })

  test('/register — 320px 无横向滚动', async ({ page, stub }) => {
    stub.setLegal({ version: '2026-12-03', terms: '<p>Terms</p>', privacy: '<p>Privacy</p>' })
    await page.goto('/register')
    await assertNoHorizontalScroll(page, '/register 320px')
  })

  test('协议提示在小屏上可见 / 320px 宽度下错误态没有横向滚动条', async ({ page, stub }) => {
    stub.setLegal({ version: '2026-12-03', terms: '<p>Terms</p>', privacy: '<p>Privacy</p>' })
    await page.goto('/register')
    await page.getByLabel('邮箱').fill('alice@example.com')
    await page.getByRole('button', { name: '获取验证码' }).click()
    await expect(page.locator('main').getByRole('alert')).toBeVisible()
    await assertNoHorizontalScroll(page, '/register 未勾选提示 320px')
  })

  test('/legal/terms — 320px 无横向滚动', async ({ page, stub }) => {
    stub.setLegal({ version: '2026-12-03', terms: '<p>Terms</p>', privacy: '<p>Privacy</p>' })
    await page.goto('/legal/terms')
    await assertNoHorizontalScroll(page, '/legal/terms 320px')
  })

  test('/account（已登录）— 320px 无横向滚动', async ({ page, stub }) => {
    await loginAs(page, stub)
    await page.goto('/account')
    await assertNoHorizontalScroll(page, '/account 320px')
  })

  test('/account 注销确认与失败提示 — 320px 无横向滚动', async ({ page, stub }) => {
    await loginAs(page, stub)
    stub.failNext('deleteAccount', { status: 500 })
    await page.goto('/account')
    await page.getByRole('button', { name: '注销账号' }).click()
    await page.getByRole('button', { name: '确认注销' }).click()
    await expect(page.getByRole('alert').filter({ hasText: '注销失败，请稍后重试' })).toBeVisible()
    await assertNoHorizontalScroll(page, '/account 注销确认与失败提示 320px')
  })

  test('重置页的可访问性与外观 / 320px 宽度下没有横向滚动条 — /forgot-password（带提示）', async ({
    page,
    stub,
  }) => {
    stub.failNext('sendCode', {
      status: 429,
      body: { statusCode: 429, message: '发送太频繁，请 40 秒后再试', retryAfterSeconds: 40 },
    })
    await page.goto('/forgot-password')
    await page.getByLabel('邮箱').fill('alice@example.com')
    await page.getByRole('button', { name: '获取验证码' }).click()
    await expect(page.locator('main').getByRole('alert')).toBeVisible()
    await assertNoHorizontalScroll(page, '/forgot-password 320px 带提示')
  })

  test('/legal/terms 宽表格在自己的容器内滚动', async ({ page, stub }) => {
    // Generate a table with 40 columns — definitely wider than 320 px
    const headers = Array.from({ length: 40 }, (_, i) => `<th>列${i + 1}</th>`).join('')
    const cells = Array.from({ length: 40 }, () => '<td>内容</td>').join('')
    stub.setLegal({
      version: '2026-12-03',
      terms: `<table><thead><tr>${headers}</tr></thead><tbody><tr>${cells}</tr></tbody></table>`,
      privacy: '<p>Privacy</p>',
    })
    // Wait until networkidle so that the RSC Suspense stream for LegalDocument has
    // fully arrived (the Suspense boundary starts empty; the table is streamed in).
    await page.goto('/legal/terms', { waitUntil: 'networkidle' })

    // 1. Page must NOT have a horizontal scrollbar
    await assertNoHorizontalScroll(page, '/legal/terms 宽表格 页面级')

    // 2. The table must be scrollable within its container.
    //    sanitizeLegalHtml wraps each <table> in <div data-table-scroll="">,
    //    which is the actual scroll container (overflow-x:auto on the wrapper div).
    //    The wrapper's scrollWidth exceeds its clientWidth when the table is wider
    //    than the viewport.
    const tableScrollable = await page.evaluate(() => {
      const table = document.querySelector('main table') as HTMLElement | null
      if (!table) return false
      const scrollContainer = table.closest('[data-table-scroll]') as HTMLElement | null
      if (!scrollContainer) return false
      return scrollContainer.scrollWidth > scrollContainer.clientWidth
    })
    expect(tableScrollable, '宽表格应在自己容器内横向滚动').toBe(true)
  })
})
