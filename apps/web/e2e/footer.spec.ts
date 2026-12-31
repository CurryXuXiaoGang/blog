/**
 * e2e tests for the footer legal links (integration-curryxu / 页脚提供协议链接).
 *
 * The links are never clicked: tests do not visit external sites.
 */
import AxeBuilder from '@axe-core/playwright'
import { test, expect, type Page } from '@playwright/test'

const LINKS = [
  { name: '用户协议', href: 'https://curryxu.com/legal/terms' },
  { name: '隐私政策', href: 'https://curryxu.com/legal/privacy' },
  { name: '订阅', href: '/subscribe' },
]

function footerLink(page: Page, name: string) {
  return page.getByRole('contentinfo').getByRole('link', { name })
}

async function expectNoHorizontalScroll(page: Page): Promise<void> {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }))
  expect(scrollWidth, '页面出现横向滚动').toBeLessThanOrEqual(clientWidth)
}

/** Press Tab until the link has focus; fails after a bounded number of presses. */
async function tabTo(page: Page, name: string): Promise<void> {
  const link = footerLink(page, name)
  for (let i = 0; i < 20; i++) {
    await page.keyboard.press('Tab')
    if (await link.evaluate((el) => el === document.activeElement)) return
  }
  throw new Error(`按 Tab 无法聚焦「${name}」`)
}

test('页脚提供协议链接 / 首页页脚的三个链接', async ({ page }) => {
  await page.goto('/')
  for (const { name, href } of LINKS) {
    await expect(footerLink(page, name)).toHaveAttribute('href', href)
    expect(await footerLink(page, name).getAttribute('target')).toBeNull()
  }
})

test('页脚链接的文字与顺序 / 点第三个链接打开订阅说明页', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('contentinfo').getByRole('link').nth(2).click()
  await expect(page).toHaveURL('/subscribe')
  await expect(page.getByRole('heading', { level: 1, name: '订阅' })).toBeVisible()
})

test.describe('页脚提供协议链接 / 小屏与键盘', () => {
  test.use({ viewport: { width: 320, height: 640 } })

  test('三个链接依次获得焦点，有焦点环与下划线，没有横向滚动', async ({ page }) => {
    await page.goto('/')
    for (const [index, { name }] of LINKS.entries()) {
      const link = footerLink(page, name)
      // Each later link must be the very next tab stop after the one before.
      if (index === 0) await tabTo(page, name)
      else await page.keyboard.press('Tab')
      await expect(link).toBeFocused()
      await expect(link).toHaveCSS('outline-width', '2px')
      await expect(link).toHaveCSS('text-decoration-line', 'underline')
      const box = await link.boundingBox()
      expect(box!.height, `「${name}」高度小于 24px`).toBeGreaterThanOrEqual(24)
    }
    await expectNoHorizontalScroll(page)
  })

  test('根字号放大到 20px 后仍无横向滚动', async ({ page }) => {
    await page.goto('/')
    await page.addStyleTag({ content: 'html { font-size: 20px; }' })
    await expect(page.locator('html')).toHaveCSS('font-size', '20px')
    await expectNoHorizontalScroll(page)
  })
})

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`页脚提供协议链接 / ${colorScheme} 外观`, () => {
    test.use({ colorScheme })

    test('首页 axe 无 serious / critical 问题', async ({ page }) => {
      await page.goto('/')
      await expect(page.getByRole('contentinfo')).toBeVisible()
      const { violations } = await new AxeBuilder({ page }).analyze()
      const bad = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
      expect(bad.map((v) => v.id)).toEqual([])
    })
  })
}
