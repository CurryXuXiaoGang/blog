/**
 * e2e tests for the header links (site-shell, integration-curryxu / 页眉账号入口指向 curryxu.com).
 *
 * External links are never followed: tests do not visit external sites, and stubExternalSites
 * answers in the browser if one ever is.
 */
import { test, expect, type Page } from '@playwright/test'
import { signIn } from './auth'
import { stubExternalSites } from './external'
import { clearPosts, seedPosts } from './seed'

const nav = (page: Page) => page.getByRole('navigation', { name: '主导航' })

function accountLink(page: Page) {
  return nav(page).getByRole('link', { name: '账号' })
}

test.beforeEach(({ context }) => stubExternalSites(context))

for (const path of ['/', '/no-such-page']) {
  test(`页眉账号入口指向 curryxu.com / ${path} 上的账号链接`, async ({ page }) => {
    await page.goto(path)
    await expect(accountLink(page)).toHaveAttribute('href', 'https://curryxu.com/account')
    expect(await accountLink(page).getAttribute('target')).toBeNull()
  })
}

test('页眉账号入口指向 curryxu.com / 账号链接点击目标不小于 24×24 CSS px', async ({ page }) => {
  await page.goto('/')
  const box = await accountLink(page).boundingBox()
  expect(box, '找不到「账号」链接').not.toBeNull()
  expect(box!.width, '账号链接宽度小于 24px').toBeGreaterThanOrEqual(24)
  expect(box!.height, '账号链接高度小于 24px').toBeGreaterThanOrEqual(24)
})

test.describe('页眉站名与导航', () => {
  test.beforeEach(() => {
    clearPosts()
    seedPosts([{ slug: 'a', title: '页眉样例', publishedAt: '2026-01-01T00:00:00Z' }])
  })
  test.afterEach(() => clearPosts())

  test('各页的站名链接指向 curryxu.com 主页', async ({ page, context }) => {
    await signIn(context, 'author')
    for (const path of ['/', '/posts/a/', '/no-such-page', '/write', '/write/edit']) {
      await page.goto(path)
      const siteName = page.getByRole('banner').getByRole('link', { name: 'curryxu' })
      await expect(siteName, path).toHaveAttribute('href', 'https://curryxu.com/')
      expect(await siteName.getAttribute('target'), path).toBeNull()
    }
  })

  test('在文章页点「博客」回博客首页', async ({ page }) => {
    await page.goto('/posts/a/')
    await nav(page).getByRole('link', { name: '博客' }).click()
    await expect(page).toHaveURL('/')
  })

  test('宽屏上导航依次为三个链接、按钮「下载」、链接「账号」，靠右', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/posts/a/')
    const items = nav(page).locator(':scope > ul > li > :is(a, button)')
    expect(
      await items.evaluateAll((nodes) =>
        nodes.map((n) => [n.tagName, n.textContent, n.getAttribute('href')]),
      ),
    ).toEqual([
      ['A', '博客', '/'],
      ['A', '我的秘书', 'https://mysecretary.curryxu.com'],
      ['A', '每日 AI 新闻', 'https://curryxu.com/news'],
      ['BUTTON', '下载', null],
      ['A', '账号', 'https://curryxu.com/account'],
    ])
    expect(await nav(page).locator('a[target]').count()).toBe(0)
    await expect(page.getByRole('banner')).not.toContainText(/首页|登录|English/)

    const contentRight = await page
      .getByRole('banner')
      .locator(':scope > div')
      .evaluate(
        (n) => n.getBoundingClientRect().right - parseFloat(getComputedStyle(n).paddingRight),
      )
    const account = (await accountLink(page).boundingBox())!
    expect(Math.abs(account.x + account.width - contentRight)).toBeLessThanOrEqual(1)
  })

  test('「下载」展开与收起，面板与按钮右对齐', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/')
    const button = nav(page).getByRole('button', { name: '下载' })
    const link = nav(page).getByRole('link', { name: /我的秘书.*AI 秘书/ })
    await expect(button).toHaveAttribute('aria-expanded', 'false')
    await expect(link).toBeHidden()

    await button.click()
    await expect(button).toHaveAttribute('aria-expanded', 'true')
    await expect(link).toBeVisible()
    await expect(link).toHaveAttribute('href', 'https://curryxu.com/download')
    const panel = (await page
      .locator(`[id="${await button.getAttribute('aria-controls')}"]`)
      .boundingBox())!
    const anchor = (await button.boundingBox())!
    expect(Math.round(panel.width)).toBe(288)
    expect(Math.abs(panel.x + panel.width - (anchor.x + anchor.width))).toBeLessThanOrEqual(1)

    await button.click()
    await expect(button).toHaveAttribute('aria-expanded', 'false')
    await expect(link).toBeHidden()
  })

  test('「下载」按 Esc、点正文、Tab 移到「账号」都收起', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/')
    const button = nav(page).getByRole('button', { name: '下载' })
    const link = nav(page).getByRole('link', { name: /我的秘书.*AI 秘书/ })

    await button.click()
    await page.keyboard.press('Tab')
    await expect(link).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(link).toBeHidden()
    await expect(button).toBeFocused()

    await button.click()
    await expect(link).toBeVisible()
    await page.getByRole('main').getByRole('heading', { level: 1 }).click()
    await expect(link).toBeHidden()

    await button.click()
    await page.keyboard.press('Tab')
    await expect(link).toBeVisible()
    await page.keyboard.press('Tab')
    await expect(accountLink(page)).toBeFocused()
    await expect(link).toBeHidden()
    await expect(button).toHaveAttribute('aria-expanded', 'false')
  })

  test('已登录时仍写「账号」，不向账号服务发请求', async ({ page, context }) => {
    await signIn(context, 'author')
    const requested: URL[] = []
    page.on('request', (request) => requested.push(new URL(request.url())))
    await page.goto('/')
    await page.waitForLoadState('networkidle')
    await expect(accountLink(page)).toHaveAttribute('href', 'https://curryxu.com/account')
    expect(requested.length).toBeGreaterThan(0)
    // 5175 is the stand-in for the login service (e2e/fake-auth), also on localhost.
    expect(
      requested.filter((url) => url.hostname !== 'localhost' || url.port === '5175').map(String),
    ).toEqual([])
  })
})
