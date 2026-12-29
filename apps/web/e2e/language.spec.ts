/**
 * e2e tests for the interface language (site-language).
 */
import { test, expect, type Page } from '@playwright/test'
import { clearPosts, seedPosts } from './seed'

const languageButton = (page: Page, name: 'English' | '中文') =>
  page.getByRole('banner').getByRole('button', { name, exact: true })

async function expectEnglish(page: Page): Promise<void> {
  const nav = page.getByRole('navigation', { name: 'Main', exact: true })
  await expect(nav.getByRole('link', { name: 'Blog', exact: true })).toBeVisible()
  await expect(page.getByRole('contentinfo').getByRole('link')).toHaveText([
    'Terms of Service',
    'Privacy Policy',
  ])
  await expect(languageButton(page, '中文')).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
}

async function expectChinese(page: Page): Promise<void> {
  const nav = page.getByRole('navigation', { name: '主导航', exact: true })
  await expect(nav.getByRole('link', { name: '博客', exact: true })).toBeVisible()
  await expect(page.getByRole('contentinfo').getByRole('link')).toHaveText(['用户协议', '隐私政策'])
  await expect(languageButton(page, 'English')).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN')
}

test.beforeEach(() => {
  clearPosts()
  seedPosts([
    {
      slug: 'long',
      title: '长文样例',
      body: '一段正文。\n\n'.repeat(80),
      publishedAt: '2026-01-01T00:00:00Z',
    },
  ])
})
test.afterEach(() => clearPosts())

test('语言按钮 / 切到英文再切回', async ({ page }) => {
  await page.goto('/posts/long/')
  await page.waitForLoadState('networkidle')
  await page.evaluate(() => window.scrollTo(0, 1000))
  const requested: string[] = []
  page.on('request', (request) => requested.push(request.url()))

  // Why the keyboard: a mouse click would scroll the header into view first.
  await languageButton(page, 'English').evaluate((el) => el.focus({ preventScroll: true }))
  await page.keyboard.press('Enter')
  await expectEnglish(page)
  expect(await page.evaluate(() => window.scrollY)).toBe(1000)

  await page.keyboard.press('Enter')
  await expectChinese(page)
  expect(await page.evaluate(() => window.scrollY)).toBe(1000)
  expect(requested).toEqual([])
})

test('选择只保留到浏览器关闭 / 换页、刷新与新标签页', async ({ page, context }) => {
  await page.goto('/')
  await languageButton(page, 'English').click()
  await expectEnglish(page)

  await page.getByRole('link', { name: '长文样例' }).click()
  await expect(page).toHaveURL('/posts/long/')
  await expectEnglish(page)

  await page.reload()
  await expectEnglish(page)

  const newTab = await context.newPage()
  await newTab.goto('/')
  await expectEnglish(newTab)

  expect(await context.cookies()).toEqual([
    expect.objectContaining({
      name: 'blog_lang',
      value: 'en',
      expires: -1,
      domain: 'localhost',
      path: '/',
      sameSite: 'Lax',
    }),
  ])
})

test('回到旧页面时跟上选择 / 后退回来', async ({ page }) => {
  await page.goto('/')
  await expectChinese(page)
  await page.getByRole('link', { name: '长文样例' }).click()
  await expect(page).toHaveURL('/posts/long/')
  await languageButton(page, 'English').click()
  await expectEnglish(page)

  await page.goBack()
  await expect(page).toHaveURL('/')
  await expectEnglish(page)
})

test('回到旧页面时跟上选择 / 另一个标签页', async ({ page, context }) => {
  const other = await context.newPage()
  await page.goto('/')
  await other.goto('/')
  await expectChinese(other)

  await languageButton(page, 'English').click()
  await expectEnglish(page)
  await other.reload()
  await expectEnglish(other)
})

test.describe('浏览器语言为 en-US', () => {
  test.use({ locale: 'en-US' })

  test('选择只保留到浏览器关闭 / 没点过就不记', async ({ page, context }) => {
    for (const path of ['/', '/posts/long/']) {
      await page.goto(path)
      await expectEnglish(page)
    }
    expect(await context.cookies()).toEqual([])
  })

  test('界面语言的决定 / 点过的优先', async ({ page }) => {
    await page.goto('/')
    await languageButton(page, '中文').click()
    await expectChinese(page)
    await page.goto('/posts/long/')
    await expectChinese(page)
  })
})
