/**
 * e2e test for target sizes on public pages (docs/baseline/design.md §7).
 */
import { test, expect, type Locator } from '@playwright/test'

async function assertMinSize(locator: Locator, label: string): Promise<void> {
  const box = await locator.boundingBox()
  expect(box, `${label}: must be rendered`).toBeTruthy()
  expect(box!.width, `${label}: width ≥ 24px`).toBeGreaterThanOrEqual(24)
  expect(box!.height, `${label}: height ≥ 24px`).toBeGreaterThanOrEqual(24)
}

test('键盘与目标尺寸 / 首页页眉与页脚的链接不小于 24 × 24 CSS px', async ({ page }) => {
  await page.goto('/')
  const nav = page.getByRole('navigation', { name: '主导航' })
  const footer = page.getByRole('contentinfo')

  await assertMinSize(page.getByRole('link', { name: 'curryxu' }), '站名')
  await assertMinSize(nav.getByRole('link', { name: '博客' }), '博客')
  await assertMinSize(nav.getByRole('link', { name: '登录' }), '登录')
  await assertMinSize(footer.getByRole('link', { name: '用户协议' }), '用户协议')
  await assertMinSize(footer.getByRole('link', { name: '隐私政策' }), '隐私政策')
  await assertMinSize(footer.getByRole('link', { name: '订阅' }), '订阅')
})
