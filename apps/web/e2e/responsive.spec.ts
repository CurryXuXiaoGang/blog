/**
 * Requirement: 认证页面的外观与小屏表现
 * Scenario: 320px 宽度下没有横向滚动条
 *
 * Uses e2e/support/stub.ts which starts a worker-scoped auth stub on port 4101
 * and resets it before each test.
 */
import { test, expect } from './support/stub'
import type { Page } from '@playwright/test'
import type { AuthStub } from '../src/testing/auth-stub/server'

function makeCookies(accessToken: string, refreshToken: string) {
  return [
    {
      name: 'cx_access_token',
      value: accessToken,
      domain: 'localhost',
      path: '/',
      httpOnly: true,
      secure: true,
      sameSite: 'Lax' as const,
    },
    {
      name: 'cx_refresh_token',
      value: refreshToken,
      domain: 'localhost',
      path: '/',
      httpOnly: true,
      secure: true,
      sameSite: 'Lax' as const,
    },
  ]
}

async function setupLoggedIn(page: Page, stub: AuthStub): Promise<void> {
  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!', nickname: 'alice' })
  const tokens = stub.mintTokens('alice@example.com', { accessSec: 3600, refreshSec: 86400 })
  await page.context().addCookies(makeCookies(tokens.accessToken, tokens.refreshToken))
}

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

  test('/legal/terms — 320px 无横向滚动', async ({ page, stub }) => {
    stub.setLegal({ version: '2026-12-03', terms: '<p>Terms</p>', privacy: '<p>Privacy</p>' })
    await page.goto('/legal/terms')
    await assertNoHorizontalScroll(page, '/legal/terms 320px')
  })

  test('/account（已登录）— 320px 无横向滚动', async ({ page, stub }) => {
    await setupLoggedIn(page, stub)
    await page.goto('/account')
    await assertNoHorizontalScroll(page, '/account 320px')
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
