/**
 * e2e tests for the header (site-shell, integration-curryxu / 页眉账号入口指向 curryxu.com).
 *
 * External links are never followed: tests do not visit external sites, and stubExternalSites
 * answers in the browser if one ever is.
 */
import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { resetFakeAuth, setAccount, signIn } from './auth'
import { stubExternalSites } from './external'
import { clearPosts, seedPosts } from './seed'

const nav = (page: Page) => page.getByRole('navigation', { name: '主导航' })

// The stand-in for the login service, and the site Playwright serves.
const AUTH = 'http://localhost:5175'
const SITE = 'http://localhost:3100'
const loginAt = (next: string) => `${AUTH}/login?next=${encodeURIComponent(next)}`

/** The entry of a reader who is not signed in; `accountLink` is that of one who is. */
const signInLink = (page: Page) => nav(page).getByRole('link', { name: '登录' })
const accountLink = (page: Page) => nav(page).getByRole('link', { name: '账号' })

const languageButton = (page: Page) => page.getByRole('button', { name: 'English' })

test.beforeEach(({ context }) => stubExternalSites(context))

for (const path of ['/', '/no-such-page']) {
  test(`页眉账号入口指向 curryxu.com / 没登录时 ${path} 上的「登录」`, async ({ page }) => {
    await page.goto(path)
    await expect(signInLink(page)).toHaveAttribute('href', loginAt(`${SITE}${path}`))
    expect(await signInLink(page).getAttribute('target')).toBeNull()
  })
}

test('页眉账号入口指向 curryxu.com / 账号链接点击目标不小于 24×24 CSS px', async ({ page }) => {
  await page.goto('/')
  const box = await signInLink(page).boundingBox()
  expect(box, '找不到「登录」链接').not.toBeNull()
  expect(box!.width, '账号链接宽度小于 24px').toBeGreaterThanOrEqual(24)
  expect(box!.height, '账号链接高度小于 24px').toBeGreaterThanOrEqual(24)
})

// The stand-in for the login service: the browser needs its cookies and CORS headers to work.
test('浏览器向登录服务询问登录状态 / 带上登录 Cookie 问到已登录', async ({ page, context }) => {
  const address = 'http://localhost:5175/api/auth/signed-in'
  await signIn(context, 'author')
  // Asked outside the page first: the page cannot read the status of an answer CORS blocks.
  expect((await context.request.get(address)).status()).toBe(200)
  await page.goto('/')
  const answer = await page.evaluate(
    (url) => fetch(url, { credentials: 'include' }).then((r) => r.json()),
    address,
  )
  expect(answer).toMatchObject({ signedIn: true })
})

test.describe(() => {
  test.beforeEach(() => {
    clearPosts()
    seedPosts([{ slug: 'a', title: '页眉样例', publishedAt: '2026-01-01T00:00:00Z' }])
  })
  test.afterEach(() => clearPosts())

  test('页眉站名回到 curryxu 主页 / 各页的站名链接', async ({ page, context }) => {
    await signIn(context, 'author')
    for (const path of ['/', '/posts/a/', '/no-such-page', '/write', '/write/edit']) {
      await page.goto(path)
      const siteName = page.getByRole('banner').getByRole('link', { name: 'curryxu' })
      await expect(siteName, path).toHaveAttribute('href', 'https://curryxu.com/')
      expect(await siteName.getAttribute('target'), path).toBeNull()
    }
  })

  test('页眉导航入口与主页一致 / 点「博客」回博客首页', async ({ page }) => {
    await page.goto('/posts/a/')
    await nav(page).getByRole('link', { name: '博客' }).click()
    await expect(page).toHaveURL('/')
  })

  test('页眉导航入口与主页一致 / 宽屏上的顺序与地址', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/posts/a/')
    await expect(signInLink(page)).toBeVisible()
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
      ['A', '登录', loginAt(`${SITE}/posts/a/`)],
    ])
    expect(await nav(page).locator('a[target]').count()).toBe(0)
    await expect(page.getByRole('banner')).not.toContainText('首页')

    const contentRight = await page
      .getByRole('banner')
      .locator(':scope > div')
      .evaluate(
        (n) => n.getBoundingClientRect().right - parseFloat(getComputedStyle(n).paddingRight),
      )
    const account = (await signInLink(page).boundingBox())!
    const language = (await languageButton(page).boundingBox())!
    // Next to each other: the button's own margin and the row's gap, 16 + 12 at this width.
    const between = language.x - (account.x + account.width)
    expect(
      Math.abs(between - 28),
      `语言按钮紧挨着「登录」，实际相隔 ${between}`,
    ).toBeLessThanOrEqual(1)
    expect(Math.abs(language.x + language.width - contentRight)).toBeLessThanOrEqual(1)
  })

  test('页眉导航入口与主页一致 / 用键盘打开「博客」后焦点留在原处', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/posts/a/')
    await page.waitForLoadState('networkidle')
    const blog = nav(page).getByRole('link', { name: '博客' })
    await blog.focus()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL('/')
    await expect(page.getByRole('main').getByRole('heading', { level: 2 }).first()).toBeVisible()
    await expect(blog).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(nav(page).getByRole('link', { name: '我的秘书' })).toBeFocused()
  })

  test('下载下拉 / 展开与收起，面板与按钮右对齐', async ({ page }) => {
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

  test('下载下拉 / 按 Esc、点正文、Tab 移到「登录」都收起', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/')
    // Until the answer the entry cannot take the focus.
    await expect(signInLink(page)).toBeVisible()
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
    await expect(signInLink(page)).toBeFocused()
    await expect(link).toBeHidden()
    await expect(button).toHaveAttribute('aria-expanded', 'false')
  })

  // site-shell「已登录时名称不变」 is one of the two scenarios here.
  test('页眉账号入口指向 curryxu.com / 已登录是「账号」（已登录时名称不变）', async ({
    page,
    context,
  }) => {
    await signIn(context, 'author')
    await page.setViewportSize({ width: 1280, height: 800 })
    const requested: URL[] = []
    page.on('request', (request) => requested.push(new URL(request.url())))
    await page.goto('/')
    await expect(accountLink(page)).toHaveAttribute('href', `${AUTH}/account`)
    expect(await accountLink(page).getAttribute('target')).toBeNull()
    await expect(nav(page).locator(':scope > ul > li > :is(a, button)')).toHaveText([
      '博客',
      '我的秘书',
      '每日 AI 新闻',
      '下载',
      '账号',
    ])
    await expect(signInLink(page)).toHaveCount(0)
    // Nothing leaves this machine: the site, its api and the stand-in are all on localhost.
    await page.waitForLoadState('networkidle')
    expect(requested.length).toBeGreaterThan(0)
    expect(requested.filter((url) => url.hostname !== 'localhost').map(String)).toEqual([])

    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('button', { name: '菜单' }).click()
    await expect(nav(page).locator('a, p')).toHaveText([
      '博客',
      '我的秘书',
      '每日 AI 新闻',
      '账号',
      '下载',
      '我的秘书',
    ])
  })
})

test.describe('查到登录状态之前', () => {
  test.beforeEach(() => resetFakeAuth())
  test.afterEach(() => resetFakeAuth())

  test('答复之前看不到「登录」「账号」，答复后其他项不移动', async ({ page, context }) => {
    await signIn(context, 'author')
    await setAccount({ delay: 500 })
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/')
    // Every entry but the account one, which is the last of the navigation.
    const others = [
      page.getByRole('banner').getByRole('link', { name: 'curryxu' }),
      nav(page).getByRole('link', { name: '博客' }),
      nav(page).getByRole('link', { name: '我的秘书', exact: true }),
      nav(page).getByRole('link', { name: '每日 AI 新闻' }),
      nav(page).getByRole('button', { name: '下载' }),
      languageButton(page),
    ]
    const lefts = () => Promise.all(others.map(async (item) => (await item.boundingBox())!.x))
    const before = await lefts()
    await expect(signInLink(page)).toHaveCount(0)
    await expect(accountLink(page)).toHaveCount(0)

    await expect(accountLink(page)).toBeVisible()

    for (const [index, left] of (await lefts()).entries()) {
      expect(Math.abs(left - before[index]), `第 ${index + 1} 项`).toBeLessThanOrEqual(1)
    }
  })
})

test.describe('next 是当前完整网址', () => {
  test.beforeEach(() => {
    clearPosts()
    seedPosts(
      Array.from({ length: 11 }, (_, i) => ({
        slug: i === 0 ? 'a' : `p${i}`,
        title: `页眉样例 ${i}`,
        publishedAt: `2026-01-${String(i + 1).padStart(2, '0')}T00:00:00Z`,
      })),
    )
  })
  test.afterEach(() => clearPosts())

  /** Clicks 「登录」 and returns the `next` the login page is given. */
  async function nextOfSignIn(page: Page) {
    await signInLink(page).click()
    await page.waitForURL(`${AUTH}/login?**`)
    return new URL(page.url()).searchParams.get('next')
  }

  test('页眉账号入口指向 curryxu.com / 站内换页后点登录', async ({ page }) => {
    await page.goto('/?page=2')
    await expect(signInLink(page)).toHaveAttribute('href', loginAt(`${SITE}/?page=2`))
    await nav(page).getByRole('link', { name: '博客' }).click()
    await expect(page).toHaveURL('/')

    expect(await nextOfSignIn(page)).toBe(`${SITE}/`)
  })

  test('页眉账号入口指向 curryxu.com / 只改查询参数后只发 click 也带新地址', async ({ page }) => {
    await page.goto('/?page=2')
    await expect(signInLink(page)).toHaveAttribute('href', loginAt(`${SITE}/?page=2`))
    // As a change of query within the site: the path stays, and nothing is announced.
    await page.evaluate(() => window.history.pushState(null, '', '/?page=2&x=1'))

    // The click alone, as assistive technology may send it: no pointerdown, no focus.
    await signInLink(page).evaluate((link: HTMLAnchorElement) => link.click())

    await page.waitForURL(`${AUTH}/login?**`)
    expect(new URL(page.url()).searchParams.get('next')).toBe(`${SITE}/?page=2&x=1`)
  })

  test('带查询、锚点与中文的网址原样带回', async ({ page }) => {
    await page.goto('/posts/a/?x=1&y=中文#部署')
    const address = page.url()
    await expect(signInLink(page)).toBeVisible()

    const next = await nextOfSignIn(page)

    expect(next).toBe(address)
    expect(decodeURIComponent(next!)).toBe(`${SITE}/posts/a/?x=1&y=中文#部署`)
  })
})

test.describe('手机页眉的菜单', () => {
  test.beforeEach(() => {
    clearPosts()
    seedPosts([
      {
        slug: 'a',
        title: '页眉样例',
        body: '[正文链接](#end)\n\n' + '一段正文。\n\n'.repeat(40),
        publishedAt: '2026-01-01T00:00:00Z',
      },
    ])
  })
  test.afterEach(() => clearPosts())

  const menuButton = (page: Page) => page.getByRole('button', { name: '菜单' })
  // Below 768px the wide navigation is not displayed, so 「主导航」 is the menu sheet.
  const downloadLink = (page: Page) => nav(page).getByRole('link', { name: '我的秘书' }).last()

  async function expectMenuClosed(page: Page) {
    await expect(menuButton(page)).toHaveAttribute('aria-expanded', 'false')
    await expect(nav(page)).toBeHidden()
  }

  test('展开后依次是四个链接与「下载」分组，点「博客」回首页并收起', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/posts/a/')
    await expectMenuClosed(page)
    await menuButton(page).click()
    await expect(signInLink(page)).toBeVisible()

    const items = nav(page).locator('a, p')
    expect(
      await items.evaluateAll((nodes) =>
        nodes.map((n) => [n.tagName, n.textContent, n.getAttribute('href')]),
      ),
    ).toEqual([
      ['A', '博客', '/'],
      ['A', '我的秘书', 'https://mysecretary.curryxu.com'],
      ['A', '每日 AI 新闻', 'https://curryxu.com/news'],
      ['A', '登录', loginAt(`${SITE}/posts/a/`)],
      ['P', '下载', null],
      ['A', '我的秘书', 'https://curryxu.com/download'],
    ])
    const tops = await items.evaluateAll((nodes) => nodes.map((n) => n.getBoundingClientRect().top))
    expect(tops).toEqual([...tops].sort((a, b) => a - b))

    await nav(page).getByRole('link', { name: '博客' }).click()
    await expect(page).toHaveURL('/')
    await expectMenuClosed(page)
  })

  test('用键盘打开「博客」后，下一次 Tab 不回到页面开头', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/posts/a/')
    await page.waitForLoadState('networkidle')
    await menuButton(page).focus()
    await page.keyboard.press('Enter')
    await page.keyboard.press('Tab')
    await expect(nav(page).getByRole('link', { name: '博客' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL('/')
    await expect(page.getByRole('main').getByRole('heading', { level: 2 }).first()).toBeVisible()
    await expectMenuClosed(page)
    await page.keyboard.press('Tab')
    await expect(page.getByRole('main').locator(':focus')).toHaveCount(1)
  })

  test('按 Esc、点正文、Tab 移到正文都收起', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 })
    await page.goto('/posts/a/')

    await menuButton(page).click()
    await page.keyboard.press('Tab')
    await expect(nav(page).getByRole('link', { name: '博客' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expectMenuClosed(page)
    await expect(menuButton(page)).toBeFocused()

    await menuButton(page).click()
    const sheet = (await nav(page).boundingBox())!
    expect(sheet.y + sheet.height, '点击处在菜单之下').toBeLessThan(600)
    expect(
      await page.evaluate(() => !!document.elementFromPoint(160, 600)?.closest('main')),
      '点击处在正文里',
    ).toBe(true)
    await page.mouse.click(160, 600)
    await expectMenuClosed(page)

    await menuButton(page).focus()
    await page.keyboard.press('Enter')
    await expect(signInLink(page)).toBeVisible()
    for (let i = 0; i < 5; i++) await page.keyboard.press('Tab')
    await expect(downloadLink(page)).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(page.getByRole('main').locator(':focus')).toHaveCount(1)
    await expectMenuClosed(page)
  })

  for (const rootSize of [16, 32]) {
    test(`320px 根字号 ${rootSize}px 收起与展开都无横向滚动、不重叠`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 640 })
      await page.goto('/')
      await page.addStyleTag({ content: `html { font-size: ${rootSize}px !important }` })

      async function expectFits() {
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
          ),
          '横向滚动',
        ).toBeLessThanOrEqual(0)
        const siteName = page.getByRole('banner').getByRole('link', { name: 'curryxu' })
        const name = (await siteName.boundingBox())!
        const button = (await menuButton(page).boundingBox())!
        const language = (await languageButton(page).boundingBox())!
        for (const [a, b, label] of [
          [name, button, '站名与「菜单」重叠'],
          [name, language, '站名与语言按钮重叠'],
          [language, button, '语言按钮与「菜单」重叠'],
        ] as const) {
          const apart =
            a.x + a.width <= b.x ||
            b.x + b.width <= a.x ||
            a.y + a.height <= b.y ||
            b.y + b.height <= a.y
          expect(apart, label).toBe(true)
        }
      }

      await expectFits()
      await menuButton(page).click()
      await expect(nav(page)).toBeVisible()
      await expectFits()
    })
  }

  test('展开后拉到 1280px，只剩一套导航', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/')
    await menuButton(page).click()
    await page.setViewportSize({ width: 1280, height: 800 })
    await expect(page.getByRole('navigation', { name: '主导航' })).toHaveCount(1)
    await expect(nav(page).getByRole('button', { name: '下载' })).toBeVisible()
    await expect(page.locator('header nav:visible')).toHaveCount(1)
    await expect(page.locator('header button[aria-label="菜单"]')).toBeHidden()
  })

  test('横屏小手机能滚到并点到最后的「我的秘书」', async ({ page }) => {
    await page.setViewportSize({ width: 667, height: 375 })
    await page.goto('/posts/a/')
    await menuButton(page).click()
    await downloadLink(page).scrollIntoViewIfNeeded()
    await expect(downloadLink(page)).toBeInViewport()
    await downloadLink(page).click()
    await expect(page).toHaveURL('https://curryxu.com/download')
    await expect(page.getByText('占位页')).toBeVisible()
  })

  for (const colorScheme of ['light', 'dark'] as const) {
    test(`菜单与下拉展开时无严重可访问性问题（${colorScheme}）`, async ({ page }) => {
      await page.emulateMedia({ colorScheme })
      async function serious() {
        const { violations } = await new AxeBuilder({ page }).analyze()
        return violations
          .filter((v) => v.impact === 'serious' || v.impact === 'critical')
          .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
      }

      await page.setViewportSize({ width: 390, height: 844 })
      await page.goto('/')
      await menuButton(page).click()
      await expect(nav(page)).toBeVisible()
      expect(await serious(), '菜单展开').toEqual([])

      await page.setViewportSize({ width: 1280, height: 800 })
      await page.goto('/')
      await nav(page).getByRole('button', { name: '下载' }).click()
      expect(await serious(), '下拉展开').toEqual([])
    })
  }
})

test.describe('页眉版式与主页一致 / 放大字号时换行', () => {
  test('768px 根字号 32px：导航换行后靠右，不重叠不超宽', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 1024 })
    await page.goto('/')
    await page.addStyleTag({ content: 'html { font-size: 32px !important }' })
    const overflow = () =>
      page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      )
    expect(await overflow(), '横向滚动').toBeLessThanOrEqual(0)

    const banner = page.getByRole('banner')
    const contentRight = await banner
      .locator(':scope > div')
      .evaluate(
        (n) => n.getBoundingClientRect().right - parseFloat(getComputedStyle(n).paddingRight),
      )
    const name = (await banner.getByRole('link', { name: 'curryxu' }).boundingBox())!
    const box = (await nav(page).boundingBox())!
    const apart =
      name.x + name.width <= box.x ||
      box.x + box.width <= name.x ||
      name.y + name.height <= box.y ||
      box.y + box.height <= name.y
    expect(apart, '站名与导航重叠').toBe(true)
    expect(Math.abs(box.x + box.width - contentRight), '导航右边缘').toBeLessThanOrEqual(1)

    const button = nav(page).getByRole('button', { name: '下载' })
    await button.click()
    const panel = (await page
      .locator(`[id="${await button.getAttribute('aria-controls')}"]`)
      .boundingBox())!
    expect(panel.x, '面板左边缘').toBeGreaterThanOrEqual(0)
    expect(panel.x + panel.width, '面板右边缘').toBeLessThanOrEqual(768)
    expect(await overflow(), '展开后横向滚动').toBeLessThanOrEqual(0)
  })

  // At 32px the items still fit on one line; at 48px they wrap among themselves.
  test('768px 根字号 48px：换行后的每一行导航都靠右', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 1024 })
    await page.goto('/')
    await page.addStyleTag({ content: 'html { font-size: 48px !important }' })
    const contentRight = await page
      .getByRole('banner')
      .locator(':scope > div')
      .evaluate(
        (n) => n.getBoundingClientRect().right - parseFloat(getComputedStyle(n).paddingRight),
      )
    // The right edge of the last item on each line, by the line's top.
    const lineEnds = await nav(page)
      .locator(':scope > ul > li > :is(a, button)')
      .evaluateAll((nodes) => {
        const ends = new Map<number, number>()
        for (const node of nodes) {
          const { top, right } = node.getBoundingClientRect()
          const line = Math.round(top)
          ends.set(line, Math.max(ends.get(line) ?? 0, right))
        }
        return [...ends.values()]
      })
    expect(lineEnds.length, '导航应当换行').toBeGreaterThan(1)
    for (const end of lineEnds) {
      expect(Math.abs(end - contentRight), `各行右边缘 ${lineEnds}`).toBeLessThanOrEqual(1)
    }
  })
})

test.describe('关闭脚本时页眉入口仍可用', () => {
  test.use({ javaScriptEnabled: false })
  test.beforeEach(() => {
    clearPosts()
    seedPosts([{ slug: 'a', title: '页眉样例', publishedAt: '2026-01-01T00:00:00Z' }])
  })
  test.afterEach(() => clearPosts())

  for (const { width, height, path } of [
    { width: 320, height: 640, path: '/' },
    { width: 1280, height: 800, path: '/posts/a/' },
  ]) {
    test(`${width}px 直接列出全部入口，没有按钮`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.goto(path)
      const banner = page.getByRole('banner')

      const links = banner.getByRole('link')
      await expect(links).toHaveText([
        'curryxu',
        '博客',
        '我的秘书',
        '每日 AI 新闻',
        '账号',
        '我的秘书',
      ])
      // The hidden wide navigation has the same word on its button.
      await expect(banner.getByText('下载', { exact: true }).filter({ visible: true })).toHaveText(
        '下载',
      )
      await expect(banner.getByRole('list', { name: '下载' }).getByRole('link')).toHaveText([
        '我的秘书',
      ])
      await expect(page.getByRole('button', { name: '菜单' })).toBeHidden()
      await expect(page.getByRole('button', { name: '下载' })).toBeHidden()
      await expect(languageButton(page)).toBeHidden()
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
        '横向滚动',
      ).toBeLessThanOrEqual(0)

      const header = (await banner.boundingBox())!
      const main = (await page.getByRole('main').boundingBox())!
      // Half a pixel of rounding.
      expect(main.y, '列表盖住正文').toBeGreaterThanOrEqual(header.y + header.height - 0.5)

      for (const link of await links.all()) await link.click({ trial: true })
    })
  }
})
