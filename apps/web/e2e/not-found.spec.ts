/**
 * e2e tests for the 404 page (site-shell / 不存在的地址显示中文说明页).
 */
import AxeBuilder from '@axe-core/playwright'
import { test, expect } from '@playwright/test'

test('不存在的地址显示中文说明页 / 打开不存在的地址', async ({ page }) => {
  const response = await page.goto('/no-such-page')
  expect(response?.status()).toBe(404)

  await expect(page.locator('h1')).toHaveCount(1)
  await expect(page.locator('h1')).toHaveText('页面不存在')
  await expect(page.getByRole('main').getByRole('link', { name: '回到博客首页' })).toHaveAttribute(
    'href',
    '/',
  )
  await expect(page.getByRole('contentinfo')).toBeVisible()
})

test('不存在的地址显示中文说明页 / 回到博客首页链接的点击区域至少 24×24', async ({ page }) => {
  await page.goto('/no-such-page')
  const box = await page.getByRole('main').getByRole('link', { name: '回到博客首页' }).boundingBox()
  expect(box?.width).toBeGreaterThanOrEqual(24)
  expect(box?.height).toBeGreaterThanOrEqual(24)
})

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`不存在的地址显示中文说明页 / 两种外观下的可访问性 — ${colorScheme}`, () => {
    test.use({ colorScheme })

    test('axe 无 serious / critical 问题', async ({ page }) => {
      await page.goto('/no-such-page')
      await expect(page.locator('h1')).toBeVisible()
      const { violations } = await new AxeBuilder({ page }).analyze()
      const bad = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
      expect(bad.map((v) => v.id)).toEqual([])
    })
  })
}

test.describe('英文界面的 404', () => {
  test.use({ locale: 'en-US' })

  test('英文界面的文字 / 页面不存在', async ({ page }) => {
    for (const path of ['/no-such-page', '/posts/no-such-post/']) {
      const response = await page.goto(path)
      expect(response?.status(), path).toBe(404)

      await expect(page.locator('html')).toHaveAttribute('lang', 'en')
      await expect(page.locator('h1')).toHaveText('Page not found')
      await expect(
        page.getByRole('main').getByRole('link', { name: 'Back to the blog home' }),
      ).toHaveAttribute('href', '/')
    }
  })

  test('其他规格的中文文字 / 英文界面的状态码不变', async ({ page }) => {
    for (const path of ['/no-such-page', '/?page=abc']) {
      const response = await page.goto(path)
      expect(response?.status(), path).toBe(404)
      await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    }
  })
})

// Why: an address that differs from the home page only in its query keeps Next's not-found page.
for (const { locale, blog, home, heading, title } of [
  { locale: 'zh-CN', blog: '博客', home: '回到博客首页', heading: '博客', title: '博客 · curryxu' },
  {
    locale: 'en-US',
    blog: 'Blog',
    home: 'Back to the blog home',
    heading: 'Blog',
    title: 'Blog · curryxu',
  },
]) {
  test.describe(`页眉导航入口与主页一致 / 在打不开的分页地址点「${blog}」`, () => {
    test.use({ locale })

    for (const [area, name] of [
      ['banner', blog],
      ['main', home],
    ] as const) {
      test(`页面上的「${name}」打开博客首页`, async ({ page }) => {
        await page.goto('/?page=99', { waitUntil: 'networkidle' })
        await expect(page.locator('h1')).not.toHaveText(heading)

        await page.getByRole(area).getByRole('link', { name, exact: true }).click()

        await expect(page).toHaveURL('/')
        await expect(page.locator('h1')).toHaveText(heading)
        await expect(page).toHaveTitle(title)
      })
    }
  })
}
