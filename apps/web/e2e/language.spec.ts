/**
 * e2e tests for the interface language (site-language).
 */
import AxeBuilder from '@axe-core/playwright'
import { test, expect, type BrowserContext, type Locator, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { get } from 'node:http'
import { join } from 'node:path'
import { resetFakeAuth, signIn } from './auth'
import { clearPosts, seedPosts, type SeedPost } from './seed'
import { boxOf, expectNoOverlap, expectTapTarget } from './tap'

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

/** node:http adds no header of its own; the browser and `fetch` both send Accept-Language. */
const read = (baseURL: string, path: string, headers: Record<string, string> = {}) =>
  new Promise<{ status: number | undefined; html: string }>((resolve, reject) => {
    get(new URL(path, baseURL), { headers }, (response) => {
      let html = ''
      response.setEncoding('utf8')
      response.on('data', (chunk: string) => (html += chunk))
      response.on('end', () => resolve({ status: response.statusCode, html }))
    }).on('error', reject)
  })

test.beforeEach(async () => {
  // A signed-in click is saved to the fake account, which would carry into the next test.
  await resetFakeAuth()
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
test.afterEach(async () => {
  clearPosts()
  await resetFakeAuth()
})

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
  await page.waitForLoadState('networkidle')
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
  await page.waitForLoadState('networkidle')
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

  await page.waitForLoadState('networkidle')
  await languageButton(page, 'English').click()
  await expectEnglish(page)
  await other.reload()
  await expectEnglish(other)
})

test('语言按钮 / 浏览器禁用 Cookie', async ({ page, context }) => {
  // Writing a cookie does nothing and raises nothing, as in a browser that blocks the site's cookies.
  await page.addInitScript(() => {
    const { get } = Object.getOwnPropertyDescriptor(Document.prototype, 'cookie')!
    Object.defineProperty(document, 'cookie', { get, set: () => {} })
  })
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })

  await page.goto('/')
  await page.waitForLoadState('networkidle')
  await languageButton(page, 'English').click()
  await expectEnglish(page)
  expect(await context.cookies()).toEqual([])

  await page.reload({ waitUntil: 'networkidle' })
  await expectChinese(page)
  expect(errors).toEqual([])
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
    await page.waitForLoadState('networkidle')
    await languageButton(page, '中文').click()
    await expectChinese(page)
    await page.goto('/posts/long/')
    await expectChinese(page)
  })
})

test('打开时直接是目标语言 / 返回的页面已是英文', async ({ baseURL }) => {
  const { status, html } = await read(baseURL!, '/', { 'Accept-Language': 'en-US' })

  expect(status).toBe(200)
  expect(html).toContain('<html lang="en"')
  expect(html).toContain('Latest posts')
  expect(html).not.toContain('最新文章')
})

test('搜索引擎看到的语言 / 爬虫请求', async ({ baseURL }) => {
  for (const [path, text] of [
    ['/', '最新文章'],
    ['/posts/long/', '分钟读完'],
  ]) {
    const { status, html } = await read(baseURL!, path)
    expect(status, path).toBe(200)
    expect(html, path).toContain('<html lang="zh-CN"')
    expect(html, path).toContain(text)
    expect(html.toLowerCase(), path).not.toContain('hreflang')
  }
})

test.describe('关闭脚本', () => {
  test.use({ javaScriptEnabled: false, locale: 'en-US' })

  test('打开时直接是目标语言 / 关闭脚本', async ({ page }) => {
    await page.goto('/')

    await expect(page.getByRole('heading', { level: 2, name: 'Latest posts' })).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    await expect(
      page.getByRole('banner').getByRole('button', { name: /^(中文|English)$/ }),
    ).toHaveCount(0)
  })
})

test.describe('写作页面固定中文', () => {
  test.use({ locale: 'en-US' })

  test.beforeEach(async ({ context, baseURL }) => {
    await context.addCookies([{ name: 'blog_lang', value: 'en', url: baseURL! }])
    await signIn(context, 'author')
  })

  test('写作页面固定中文 / 选了英文后进写作页', async ({ page, context, baseURL }) => {
    for (const path of ['/write', '/write/edit']) {
      const { html } = await read(baseURL!, path, {
        Cookie: 'blog_lang=en',
        'Accept-Language': 'en-US',
      })
      expect(html, path).toContain('<html lang="zh-CN"')

      await page.goto(path, { waitUntil: 'networkidle' })
      await expect(page.locator('html'), path).toHaveAttribute('lang', 'zh-CN')
      await expect(page.getByRole('navigation', { name: '主导航', exact: true })).toBeVisible()
      await expect(page.getByRole('contentinfo').getByRole('link')).toHaveText([
        '用户协议',
        '隐私政策',
      ])
      await expect(
        page.getByRole('banner').getByRole('button', { name: /^(中文|English)$/ }),
      ).toHaveCount(0)
      await expect(
        path === '/write'
          ? page.getByRole('main').getByRole('link', { name: '写新文章' })
          : page.getByRole('textbox', { name: '标题' }),
      ).toBeVisible()
    }
    const recorded = (await context.cookies()).find((cookie) => cookie.name === 'blog_lang')
    expect(recorded?.value).toBe('en')

    await page.goto('/')
    await expectEnglish(page)
  })

  test('写作页面固定中文 / 从写作页点回博客', async ({ page }) => {
    await page.goto('/write', { waitUntil: 'networkidle' })
    await page.getByRole('navigation').getByRole('link', { name: '博客', exact: true }).click()

    await expect(page).toHaveURL('/')
    await expect(page.getByRole('heading', { level: 2, name: 'Latest posts' })).toBeVisible()
    await expectEnglish(page)
  })
})

test.describe('首屏与浏览器一致', () => {
  test.use({ locale: 'en-US' })

  // Text the browser draws in another language than the server's reports a hydration error here.
  // A difference in attributes only, such as an accessible name, is not reported.
  for (const [path, heading] of [
    ['/', 'Blog'],
    ['/posts/long/', '长文样例'],
    ['/no-such-page', 'Page not found'],
    ['/posts/nope/', 'Page not found'],
    ['/?page=abc', 'Page not found'],
    ['/write', '写作'],
    ['/write/edit', null],
  ] as const) {
    test(`打开时直接是目标语言 / ${path} 没有控制台错误`, async ({ page, context }) => {
      await signIn(context, 'author')
      const errors: string[] = []
      page.on('pageerror', (error) => errors.push(error.message))
      page.on('console', (message) => {
        // The browser logs two expected 404s: the not-found page itself, and the editor asking
        // for the post of the id it has just made up.
        const { url } = message.location()
        const expected =
          message.text().startsWith('Failed to load resource') &&
          message.text().includes('404') &&
          (url === page.url() || /\/api\/v1\/admin\/posts\/[0-9a-f-]{36}$/.test(url))
        if (message.type() === 'error' && !expected) errors.push(`${message.text()} ${url}`)
      })

      await page.goto(path, { waitUntil: 'networkidle' })

      if (heading) await expect(page.locator('h1')).toHaveText(heading)
      else await expect(page.getByRole('textbox', { name: '标题' })).toBeVisible()
      expect(errors).toEqual([])
    })
  }
})

/** Eleven posts, so the list has a second page; the sample article has a post on either side. */
const NARROW_POSTS: SeedPost[] = Array.from({ length: 11 }, (_, i) => {
  const post = {
    slug: `post-${i + 1}`,
    title: `示例：${'ASampleTitleWithoutAnySpaces'.repeat(3)} ${i + 1}`,
    publishedAt: new Date(Date.UTC(2026, 10, 1 + i)).toISOString(),
  }
  return i === 9
    ? { ...post, body: readFileSync(join(import.meta.dirname, 'sample-post.md'), 'utf-8') }
    : post
})
const ARTICLE = '/posts/post-10/'

async function expectNoHorizontalScroll(page: Page, path: string): Promise<void> {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }))
  expect.soft(scrollWidth, `${path} 出现横向滚动`).toBeLessThanOrEqual(clientWidth)
}

async function expectApart(controls: Locator[]): Promise<void> {
  for (const [index, first] of controls.entries()) {
    for (const second of controls.slice(index + 1)) await expectNoOverlap(first, second)
  }
}

test.describe('英文界面的窄屏与点击范围', () => {
  test.use({ locale: 'en-US' })

  test.beforeEach(() => {
    clearPosts()
    seedPosts(NARROW_POSTS)
  })

  test('英文界面的窄屏与点击范围 / 320px 的英文页面', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 })
    // With each page, the texts of its page links and page number.
    for (const [path, heading, pageItems] of [
      ['/', 'Blog', ['Page 1', 'Next']],
      ['/?page=2', 'Blog', ['Previous', 'Page 2']],
      [ARTICLE, NARROW_POSTS[9].title, []],
      ['/no-such-page', 'Page not found', []],
    ] as const) {
      await page.goto(path, { waitUntil: 'networkidle' })
      await expect(page.locator('h1')).toHaveText(heading)
      await expect(page.locator('html')).toHaveCSS('font-size', '16px')
      await expectNoHorizontalScroll(page, path)

      const header = page.getByRole('banner')
      const language = languageButton(page, '中文')
      await expectTapTarget(page, language)
      await expectApart([
        header.getByRole('link', { name: 'curryxu' }),
        language,
        header.getByRole('button', { name: 'Menu', exact: true }),
      ])

      const items = page.getByRole('navigation', { name: 'Pagination' }).locator(':scope > *')
      await expect(items).toHaveText([...pageItems])
      await expectApart(await items.all())
    }
  })

  for (const { width, fontSize } of [
    { width: 320, fontSize: '32px' },
    { width: 1280, fontSize: '16px' },
  ]) {
    for (const colorScheme of ['light', 'dark'] as const) {
      const name = `放大字号与无障碍 — ${width}px、根字号 ${fontSize}、${colorScheme}`
      test(`英文界面的窄屏与点击范围 / ${name}`, async ({ page }) => {
        await page.setViewportSize({ width, height: 800 })
        await page.emulateMedia({ colorScheme })
        for (const [path, heading] of [
          ['/', 'Blog'],
          [ARTICLE, NARROW_POSTS[9].title],
        ]) {
          await page.goto(path, { waitUntil: 'networkidle' })
          await expect(page.locator('h1')).toHaveText(heading)
          await expect(page.locator('html')).toHaveAttribute('lang', 'en')
          await page.addStyleTag({ content: `html { font-size: ${fontSize}; }` })
          await expect(page.locator('html')).toHaveCSS('font-size', fontSize)

          await expectNoHorizontalScroll(page, path)
          const { violations } = await new AxeBuilder({ page }).analyze()
          const bad = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
          expect
            .soft(
              bad.map((v) => v.id),
              path,
            )
            .toEqual([])
        }
      })
    }
  }
})

/** The tab title and the page's text must be in the same language, the one the page is using. */
test.describe('首页的标签标题跟着页面语言', () => {
  const TITLE = { zh: '博客 · curryxu', en: 'Blog · curryxu' }

  // Eleven posts in all, so that /?page=2 is a page of the list.
  test.beforeEach(() => {
    seedPosts(
      Array.from({ length: 10 }, (_, i) => ({
        slug: `older-${i + 1}`,
        title: `旧文 ${i + 1}`,
        publishedAt: new Date(Date.UTC(2025, 0, 1 + i)).toISOString(),
      })),
    )
  })

  /** Clicks 「博客」 in the header and waits for the server's answer, title included. */
  async function clickBlog(page: Page, name: '博客' | 'Blog'): Promise<void> {
    await page.evaluate(() => Object.assign(window, { sameDocument: true }))
    const answered = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/' &&
        response.request().headers()['rsc'] === '1' &&
        !response.request().headers()['next-router-prefetch'],
    )
    await page.getByRole('banner').getByRole('link', { name, exact: true }).click()
    await (await answered).finished()
    await expect(page).toHaveURL('/')
    // Why a pause: the title arrives after the page text and nothing on screen says when.
    await page.waitForTimeout(1000)
    expect(await page.evaluate(() => 'sameDocument' in window)).toBe(true)
  }

  for (const from of ['/', '/posts/long/']) {
    test(`首页的标签标题跟着页面语言 / 另一个标签页改过语言，从 ${from} 点博客`, async ({
      page,
      context,
    }) => {
      await page.goto(from, { waitUntil: 'networkidle' })
      const other = await context.newPage()
      await other.goto('/', { waitUntil: 'networkidle' })
      await languageButton(other, 'English').click()
      await expectEnglish(other)

      await page.bringToFront()
      await clickBlog(page, '博客')

      await expectChinese(page)
      expect(await page.title()).toBe(TITLE.zh)
    })
  }

  for (const from of ['/', '/?page=2', '/posts/long/']) {
    test(`首页的标签标题跟着页面语言 / 在 ${from} 点 English 后马上点博客`, async ({ page }) => {
      await page.goto(from, { waitUntil: 'networkidle' })
      await languageButton(page, 'English').click()
      await clickBlog(page, 'Blog')

      await expectEnglish(page)
      expect(await page.title()).toBe(TITLE.en)

      // Leaving the home page gives the title back to the page that is shown.
      if (from === '/posts/long/') {
        await page.goBack()
        await expect(page).toHaveURL(from)
        await expect(page.locator('h1')).toHaveText('长文样例')
        await expect(page).toHaveTitle('长文样例')
      }
    })
  }

  // The link prefetches the home page, title included, while the cookie still says Chinese. Such
  // a copy expires, or may not have arrived yet; then the title is the one the cookie asks for now.
  for (const from of ['/', '/?page=2', '/posts/long/', '/write']) {
    test(`首页的标签标题跟着页面语言 / 另一个标签页改过语言且没有预取到，从 ${from} 点博客`, async ({
      page,
      context,
    }) => {
      if (from === '/write') await signIn(context, 'author')
      await page.route('**/*', (route) =>
        route.request().headers()['next-router-prefetch'] ? route.abort() : route.continue(),
      )
      await page.goto(from, { waitUntil: 'networkidle' })
      const other = await context.newPage()
      await other.goto('/', { waitUntil: 'networkidle' })
      await languageButton(other, 'English').click()
      await expectEnglish(other)

      await page.bringToFront()
      await clickBlog(page, '博客')

      await expectChinese(page)
      expect(await page.title()).toBe(TITLE.zh)
    })
  }

  test('首页的标签标题跟着页面语言 / 从写作页点博客', async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: 'blog_lang', value: 'en', url: baseURL! }])
    await signIn(context, 'author')
    await page.goto('/write', { waitUntil: 'networkidle' })
    await clickBlog(page, '博客')

    await expectEnglish(page)
    expect(await page.title()).toBe(TITLE.en)
  })

  test('首页的标签标题跟着页面语言 / 写作页开着时另一个标签页改过语言', async ({
    page,
    context,
  }) => {
    await signIn(context, 'author')
    await page.goto('/write', { waitUntil: 'networkidle' })
    const other = await context.newPage()
    await other.goto('/', { waitUntil: 'networkidle' })
    await languageButton(other, 'English').click()
    await expectEnglish(other)

    await page.bringToFront()
    await clickBlog(page, '博客')

    await expectChinese(page)
    expect(await page.title()).toBe(TITLE.zh)
  })
})

// The sign-in entry and the header around it in both languages. That no other entry moves between
// the two states is in site-shell.spec.ts.
test.describe('登录入口在两种语言下', () => {
  const TEXTS = {
    zh: { nav: '主导航', menu: '菜单', other: 'English', out: '登录', in: '账号' },
    en: { nav: 'Main', menu: 'Menu', other: '中文', out: 'Sign in', in: 'Account' },
  } as const
  type Lang = keyof typeof TEXTS

  async function prepare(context: BrowserContext, lang: Lang, signedIn: boolean): Promise<void> {
    await context.addCookies([{ name: 'blog_lang', value: lang, url: 'http://localhost:3100' }])
    if (signedIn) await signIn(context, 'author')
  }

  const state = (signedIn: boolean) => (signedIn ? '已登录' : '没登录')
  const entryOf = (page: Page, lang: Lang, signedIn: boolean) =>
    page.getByRole('banner').getByRole('link', {
      name: TEXTS[lang][signedIn ? 'in' : 'out'],
      exact: true,
    })

  for (const lang of ['zh', 'en'] as const) {
    for (const signedIn of [false, true]) {
      test(`登录入口在两种语言下 / 1280px 语言按钮贴内容区右边缘（${lang}、${state(signedIn)}）`, async ({
        page,
        context,
      }) => {
        await page.setViewportSize({ width: 1280, height: 800 })
        await prepare(context, lang, signedIn)
        await page.goto('/')
        await expect(entryOf(page, lang, signedIn)).toBeVisible()

        const contentRight = await page
          .getByRole('banner')
          .locator(':scope > div')
          .evaluate(
            (n) => n.getBoundingClientRect().right - parseFloat(getComputedStyle(n).paddingRight),
          )
        const button = await boxOf(languageButton(page, TEXTS[lang].other))
        expect(Math.abs(button.x + button.width - contentRight)).toBeLessThanOrEqual(1)
      })
    }
  }

  // Chinese and signed out is in header.spec.ts.
  const OTHERS = [
    { lang: 'zh', signedIn: true },
    { lang: 'en', signedIn: false },
    { lang: 'en', signedIn: true },
  ] as const

  for (const { lang, signedIn } of OTHERS) {
    for (const fontSize of ['16px', '32px']) {
      test(`登录入口在两种语言下 / 320px 根字号 ${fontSize} 收起与展开菜单（${lang}、${state(signedIn)}）`, async ({
        page,
        context,
      }) => {
        await page.setViewportSize({ width: 320, height: 640 })
        await prepare(context, lang, signedIn)
        await page.goto('/', { waitUntil: 'networkidle' })
        await page.addStyleTag({ content: `html { font-size: ${fontSize} !important; }` })
        await expect(page.locator('html')).toHaveCSS('font-size', fontSize)

        const header = page.getByRole('banner')
        const menu = header.getByRole('button', { name: TEXTS[lang].menu, exact: true })
        const controls = [
          header.getByRole('link', { name: 'curryxu' }),
          languageButton(page, TEXTS[lang].other),
          menu,
        ]
        await expectNoHorizontalScroll(page, '菜单收起')
        await expectApart(controls)

        await menu.click()
        await expect(entryOf(page, lang, signedIn)).toBeVisible()
        await expectNoHorizontalScroll(page, '菜单展开')
        await expectApart(controls)
      })
    }

    for (const colorScheme of ['light', 'dark'] as const) {
      test(`登录入口在两种语言下 / 无严重可访问性问题（${lang}、${state(signedIn)}、${colorScheme}）`, async ({
        page,
        context,
      }) => {
        await page.emulateMedia({ colorScheme })
        await prepare(context, lang, signedIn)
        async function serious(): Promise<string[]> {
          const { violations } = await new AxeBuilder({ page }).analyze()
          return violations
            .filter((v) => v.impact === 'serious' || v.impact === 'critical')
            .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
        }

        await page.setViewportSize({ width: 1280, height: 800 })
        await page.goto('/', { waitUntil: 'networkidle' })
        await expect(entryOf(page, lang, signedIn)).toBeVisible()
        expect(await serious(), '宽屏页眉').toEqual([])

        await page.setViewportSize({ width: 390, height: 844 })
        await page
          .getByRole('banner')
          .getByRole('button', { name: TEXTS[lang].menu, exact: true })
          .click()
        await expect(
          page
            .getByRole('navigation', { name: TEXTS[lang].nav, exact: true })
            .getByRole('link', { name: TEXTS[lang][signedIn ? 'in' : 'out'], exact: true }),
        ).toBeVisible()
        expect(await serious(), '菜单展开').toEqual([])
      })
    }
  }
})
