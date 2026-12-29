/**
 * e2e tests for the 404 page (site-shell / 不存在的地址显示中文说明页).
 */
import AxeBuilder from '@axe-core/playwright'
import { test, expect, type Page } from '@playwright/test'
import { clearPosts, seedPosts } from './seed'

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
for (const { locale, blog, menu, home, title } of [
  { locale: 'zh-CN', blog: '博客', menu: '菜单', home: '回到博客首页', title: '博客 · curryxu' },
  {
    locale: 'en-US',
    blog: 'Blog',
    menu: 'Menu',
    home: 'Back to the blog home',
    title: 'Blog · curryxu',
  },
]) {
  test.describe(`不存在的地址显示中文说明页 / 从说明页回到首页 — ${locale}`, () => {
    test.use({ locale })

    test.beforeEach(() => {
      clearPosts()
      seedPosts([{ slug: 'first', title: '第一篇', publishedAt: '2026-01-01T00:00:00Z' }])
    })
    test.afterEach(() => clearPosts())

    const WAYS = [
      {
        way: `电脑页眉的「${blog}」`,
        width: 1280,
        click: (page: Page) =>
          page.getByRole('banner').getByRole('link', { name: blog, exact: true }).click(),
      },
      {
        way: `手机菜单的「${blog}」`,
        width: 375,
        click: async (page: Page) => {
          await page.getByRole('button', { name: menu, exact: true }).click()
          await page.getByRole('banner').getByRole('link', { name: blog, exact: true }).click()
        },
      },
      {
        way: `正文的「${home}」`,
        width: 1280,
        click: (page: Page) =>
          page.getByRole('main').getByRole('link', { name: home, exact: true }).click(),
      },
    ]

    for (const address of ['/?page=99', '/?page=abc', '/no-such-page']) {
      for (const { way, width, click } of WAYS) {
        test(`在 ${address} 点${way}`, async ({ page }) => {
          await page.setViewportSize({ width, height: 800 })
          await page.goto(address, { waitUntil: 'networkidle' })
          await expect(page.getByRole('link', { name: '第一篇' })).toHaveCount(0)

          await click(page)

          await expect(page).toHaveURL('/')
          await expect(page.getByRole('link', { name: '第一篇' })).toBeVisible()
          await expect(page.locator('h1')).toHaveText(blog)
          await expect(page).toHaveTitle(title)
        })
      }
    }
  })
}

test.describe('不存在的地址显示中文说明页 / 从说明页回到首页不反复重载', () => {
  test.beforeEach(() => {
    clearPosts()
    seedPosts([{ slug: 'first', title: '第一篇', publishedAt: '2026-01-01T00:00:00Z' }])
  })
  test.afterEach(() => clearPosts())

  /** Every document the tab loads from now on; a second of quiet rules out a reload loop. */
  function countLoads(page: Page): () => Promise<number> {
    let loads = 0
    page.on('load', () => (loads += 1))
    return async () => {
      await page.waitForTimeout(1000)
      return loads
    }
  }

  const heading = (page: Page) => page.locator('h1')

  test('换到另一个打不开的分页地址只重载一次，后退和前进各一次', async ({ page }) => {
    await page.goto('/?page=99', { waitUntil: 'networkidle' })
    const loads = countLoads(page)

    // No link leads there; pushState tells Next's router about the new address as a link would.
    await page.evaluate(() => history.pushState(null, '', '/?page=98'))
    expect(await loads()).toBe(1)
    await expect(page).toHaveURL('/?page=98')
    await expect(heading(page)).toHaveText('页面不存在')

    await page.goBack()
    await expect(page).toHaveURL('/?page=99')
    await expect(heading(page)).toHaveText('页面不存在')
    expect(await loads()).toBe(2)

    await page.goForward()
    await expect(page).toHaveURL('/?page=98')
    await expect(heading(page)).toHaveText('页面不存在')
    expect(await loads()).toBe(3)
  })

  test('点「博客」回到首页后，后退和前进都显示对应的页面', async ({ page }) => {
    await page.goto('/?page=99', { waitUntil: 'networkidle' })
    const loads = countLoads(page)

    await page.getByRole('banner').getByRole('link', { name: '博客', exact: true }).click()
    await expect(page.getByRole('link', { name: '第一篇' })).toBeVisible()
    expect(await loads()).toBe(1)

    await page.goBack()
    await expect(page).toHaveURL('/?page=99')
    await expect(heading(page)).toHaveText('页面不存在')
    // The browser still counts both addresses as one document, so going back loads nothing.
    expect(await loads()).toBe(1)

    await page.goForward()
    await expect(page).toHaveURL('/')
    await expect(page.getByRole('link', { name: '第一篇' })).toBeVisible()
    expect(await loads()).toBe(2)
  })
})
