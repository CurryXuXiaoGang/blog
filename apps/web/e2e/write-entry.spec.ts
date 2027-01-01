/**
 * The home page's link to the writing page (post-authoring; site-shell for how it looks): who
 * sees it, and that nothing else moves when it appears.
 */
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type BrowserContext, type Page, type Route } from '@playwright/test'
import { refreshCount, resetFakeAuth, setAccount, signedInCount, signIn } from './auth'
import { expectSamePage } from './same-page'
import { clearPosts, seedPosts } from './seed'
import { boxOf, expectNoOverlap, expectTapTarget } from './tap'

const AUTH = 'http://localhost:5175'
const ASK = `${AUTH}/api/auth/signed-in`

const entry = (page: Page) => page.locator('main a[href="/write"]')
const heading = (page: Page) => page.getByRole('main').getByRole('heading', { level: 1 })
const searchForm = (page: Page) => page.locator('main form')
/** The author card and the list card, under the title row. */
const cards = (page: Page) => page.locator('main > div > :not(:first-child)')
const headerLoginLinks = (page: Page) => page.locator(`body > header a[href^="${AUTH}/login"]`)

/** The header has settled on 「登录」: its link in the wide navigation and the one in the menu. */
const expectSignedOut = (page: Page) => expect(headerLoginLinks(page)).toHaveCount(2)

async function expectNoEntry(page: Page): Promise<void> {
  await expect(heading(page)).toBeVisible()
  // The whole page, not only the body: nowhere on the home page leads to the writing page.
  await expect(page.locator('a[href*="/write"]')).toHaveCount(0)
  await expect(page.getByRole('alert').filter({ hasText: /\S/ })).toHaveCount(0)
}

const english = (context: BrowserContext) =>
  context.addCookies([{ name: 'blog_lang', value: 'en', url: 'http://localhost:3100' }])

/** Playwright's Chromium keeps no back-forward cache, so the page is told it was restored. */
const restore = (page: Page) =>
  page.evaluate(() => {
    for (const type of ['pagehide', 'pageshow']) {
      window.dispatchEvent(new PageTransitionEvent(type, { persisted: true }))
    }
  })

/** Keeps the login service's answer back; the function returned lets it go. */
async function holdAnswer(page: Page): Promise<() => Promise<void>> {
  const held: Route[] = []
  await page.route(ASK, (route) => {
    held.push(route)
  })
  return async () => {
    expect(held).toHaveLength(1)
    await held[0].continue()
  }
}

test.beforeEach(async () => {
  await resetFakeAuth()
  clearPosts()
  seedPosts([{ slug: 'a', title: '入口样例', publishedAt: '2026-01-01T00:00:00Z' }])
})
test.afterEach(async () => {
  clearPosts()
  await resetFakeAuth()
})

test.describe('首页的写文章入口', () => {
  for (const [lang, name] of [
    ['zh', '写文章'],
    ['en', 'Write'],
  ] as const) {
    test(`登录后从首页到写作页（${lang}）`, async ({ context, page }) => {
      if (lang === 'en') await english(context)
      await signIn(context, 'author')

      await page.goto('/')
      const link = page.getByRole('main').getByRole('link', { name, exact: true })
      await expect(link).toHaveAttribute('href', '/write')
      await page.waitForLoadState('networkidle')
      expect(await signedInCount()).toBe(1)
      expect(await refreshCount()).toBe(0)

      await link.click()
      await expect(page).toHaveURL('/write')
    })
  }

  test('含分页', async ({ context, page }) => {
    seedPosts(
      Array.from({ length: 10 }, (_, i) => ({
        slug: `p${i}`,
        title: `分页样例 ${i}`,
        publishedAt: `2026-02-${String(i + 1).padStart(2, '0')}T00:00:00Z`,
      })),
    )
    await signIn(context, 'author')

    await page.goto('/?page=2')

    await expect(page.getByRole('link', { name: '入口样例' })).toBeVisible()
    await expect(entry(page)).toBeVisible()
  })

  test('没登录或问不到时不显示（没登录）', async ({ page }) => {
    await page.goto('/')

    await expectSignedOut(page)
    await expectNoEntry(page)
  })

  test('没登录或问不到时不显示（503）', async ({ context, page }) => {
    await signIn(context, 'author', { session: 'down' })
    const answered = page.waitForResponse(ASK)

    await page.goto('/')

    expect((await answered).status()).toBe(503)
    await expectSignedOut(page)
    await expectNoEntry(page)
  })

  test('没登录或问不到时不显示（连不上）', async ({ context, page }) => {
    await signIn(context, 'author')
    let asked = 0
    await context.route(ASK, (route) => {
      asked += 1
      return route.abort('connectionrefused')
    })

    await page.goto('/')

    await expectSignedOut(page)
    await expectNoEntry(page)
    expect(asked).toBe(1)
  })

  test.describe(() => {
    test.use({ javaScriptEnabled: false })

    test('没登录或问不到时不显示（关闭脚本）', async ({ context, page }) => {
      await signIn(context, 'author')

      await page.goto('/')

      await expectNoEntry(page)
    })
  })

  test('答复很慢', async ({ context, page }) => {
    await signIn(context, 'author')
    await setAccount({ delay: 3000 })
    let answered = false
    page.on('response', (response) => {
      if (response.url() === ASK) answered = true
    })

    await page.goto('/')

    await expectSignedOut(page)
    await expect(entry(page)).toHaveCount(0)
    expect(answered, '要在答复之前看').toBe(false)
    await expect(entry(page)).toBeVisible()
    expect(answered).toBe(true)
  })

  test('没有写作权限的账号', async ({ context, page }) => {
    await signIn(context, 'stranger')
    await page.goto('/')

    await entry(page).click()

    await expect(page).toHaveURL('/write')
    await expect(page.getByText('这个账号没有写作权限')).toBeVisible()
  })

  test('登录状态变了以后回到首页', async ({ context, page }) => {
    await page.goto('/')
    await expectSignedOut(page)
    await expectNoEntry(page)

    await signIn(context, 'author')
    await page.goto('/')
    await expect(entry(page)).toBeVisible()

    await context.clearCookies({ name: /^cx_/ })
    await page.goto('/')
    await expectSignedOut(page)
    await expectNoEntry(page)

    // Restored from the back-forward cache: as it was left until the new answer comes.
    await setAccount({ delay: 1500 })
    await signIn(context, 'author')
    await restore(page)
    // Why a pause: a change made by the restore itself would show by now; the answer is not due.
    await page.waitForTimeout(500)
    expect(await entry(page).count()).toBe(0)
    await expect(entry(page)).toBeVisible()

    await context.clearCookies({ name: /^cx_/ })
    await restore(page)
    // Why a pause: as above.
    await page.waitForTimeout(500)
    expect(await entry(page).isVisible()).toBe(true)
    await expect(entry(page)).toHaveCount(0)
  })

  test('初始页面与登录 Cookie 无关', async ({ request }) => {
    const token = await request.get('http://127.0.0.1:5175/e2e/token?sub=e2e-author')
    const cookie = `cx_access=${((await token.json()) as { token: string }).token}`
    const anonymous = await request.get('/')
    const signedIn = await request.get('/', { headers: { Cookie: cookie } })

    expect(anonymous.status()).toBe(200)
    expect(signedIn.status()).toBe(200)
    const [without, withCookie] = [await anonymous.text(), await signedIn.text()]
    expect(without).toContain('入口样例')
    expectSamePage(withCookie, without)
    expect(without).not.toContain('href="/write"')
  })
})

test.describe('写文章入口的版式', () => {
  const measure = async (page: Page) => {
    await expect(cards(page)).toHaveCount(2)
    return Promise.all(
      [heading(page), searchForm(page), cards(page).nth(0), cards(page).nth(1)].map(boxOf),
    )
  }

  for (const width of [320, 390, 640, 1280]) {
    test(`出现时页面不动（${width}px）`, async ({ context, page }) => {
      await page.setViewportSize({ width, height: 800 })
      await signIn(context, 'author')
      const release = await holdAnswer(page)
      await page.goto('/')
      // A second without an answer: the header says 「登录」, the page still shows no entry.
      await expectSignedOut(page)
      await expect(entry(page)).toHaveCount(0)
      const before = await measure(page)

      await release()
      await expect(entry(page)).toBeVisible()

      expect(await measure(page)).toEqual(before)
    })
  }

  for (const width of [390, 1280]) {
    test(`没登录时没有空白（${width}px）`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 })
      await page.goto('/')
      await expectSignedOut(page)

      const row = page.locator('main > div > div:first-child > *')
      await expect(row).toHaveCount(2)
      expect(await row.evaluateAll((all) => all.map((el) => el.tagName))).toEqual(['H1', 'FORM'])
      if (width === 390) {
        const [title, form] = [await boxOf(heading(page)), await boxOf(searchForm(page))]
        expect(Math.abs(form.y - (title.y + title.height) - 16)).toBeLessThanOrEqual(1)
      }
    })
  }

  for (const width of [320, 390, 1280]) {
    for (const [lang, name] of [
      ['zh', '写文章'],
      ['en', 'Write'],
    ] as const) {
      for (const colorScheme of ['light', 'dark'] as const) {
        test(`各种宽度下不挤（${width}px ${lang} ${colorScheme}）`, async ({ context, page }) => {
          await page.setViewportSize({ width, height: 800 })
          await page.emulateMedia({ colorScheme })
          if (lang === 'en') await english(context)
          await signIn(context, 'author')
          await page.goto('/')
          const link = entry(page)
          await expect(link).toHaveText(name)

          const lines = await link.evaluate((el) => {
            const range = document.createRange()
            range.selectNodeContents(el)
            return range.getClientRects().length
          })
          expect(lines).toBe(1)
          const [box, title] = [await boxOf(link), await boxOf(heading(page))]
          expect(
            Math.abs(box.y + box.height / 2 - (title.y + title.height / 2)),
          ).toBeLessThanOrEqual(1)
          expect(box.x).toBeGreaterThanOrEqual(title.x + title.width)
          await expectNoOverlap(link, heading(page))
          await expectNoOverlap(link, searchForm(page))
          await expectTapTarget(page, link)
          expect(
            await page.evaluate(
              () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
            ),
          ).toBe(true)
          const { violations } = await new AxeBuilder({ page }).analyze()
          expect(
            violations
              .filter((v) => v.impact === 'serious' || v.impact === 'critical')
              .map((v) => v.id),
          ).toEqual([])
        })
      }
    }
  }

  for (const width of [640, 1024, 1280]) {
    test(`字号调大时下面不动（${width}px）`, async ({ context, page }) => {
      await page.setViewportSize({ width, height: 800 })
      await signIn(context, 'author')
      const release = await holdAnswer(page)
      await page.goto('/')
      await expectSignedOut(page)
      await page.addStyleTag({ content: 'html { font-size: 32px }' })
      await expect(entry(page)).toHaveCount(0)
      const [title, form, ...below] = await measure(page)

      await release()
      await expect(entry(page)).toBeVisible()

      const [titleAfter, formAfter, ...belowAfter] = await measure(page)
      expect(titleAfter).toEqual(title)
      expect(belowAfter).toEqual(below)
      expect(formAfter.y).toBe(form.y)
      expect(formAfter.width).toBeLessThanOrEqual(form.width)
      // Here the button does not fit beside the form as it was: only a row that cannot wrap
      // keeps the form on the line.
      if (width === 1024) expect(formAfter.width).toBeLessThan(form.width)
    })
  }
})

test.describe('链接可辨识', () => {
  for (const { colorScheme, border, hover, ring } of [
    {
      colorScheme: 'light',
      border: 'rgb(128, 134, 143)',
      hover: 'rgb(243, 244, 245)',
      ring: 'rgb(79, 106, 240)',
    },
    {
      colorScheme: 'dark',
      border: 'rgb(112, 117, 125)',
      hover: 'rgb(35, 36, 39)',
      ring: 'rgb(130, 150, 247)',
    },
  ] as const) {
    test(`首页的写文章（${colorScheme}）`, async ({ context, page }) => {
      await page.emulateMedia({ colorScheme })
      await signIn(context, 'author')
      await page.goto('/')
      const link = entry(page)
      const plain = () => expect(link).toHaveCSS('text-decoration-line', 'none')

      await expect(link).toHaveCSS('border-top-width', '1px')
      await expect(link).toHaveCSS('border-top-style', 'solid')
      await expect(link).toHaveCSS('border-top-color', border)
      await expect(link).not.toHaveCSS('background-color', hover)
      await plain()

      await link.hover()
      await expect(link).toHaveCSS('background-color', hover)
      await plain()

      await page.mouse.move(0, 0)
      await page.getByRole('searchbox', { name: '搜索文章' }).focus()
      await page.keyboard.press('Shift+Tab')
      await expect(link).toBeFocused()
      await expect(link).toHaveCSS('outline-style', 'solid')
      await expect(link).toHaveCSS('outline-width', '2px')
      await expect(link).toHaveCSS('outline-color', ring)
      await plain()
    })
  }
})
