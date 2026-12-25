/**
 * e2e tests for the header 「账号」 link (integration-curryxu / 页眉账号入口指向 curryxu.com).
 *
 * The link is never clicked: tests do not visit external sites.
 */
import { test, expect, type Page } from '@playwright/test'

function accountLink(page: Page) {
  return page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '账号' })
}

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
