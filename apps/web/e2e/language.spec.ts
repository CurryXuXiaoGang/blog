/**
 * e2e tests for the interface language (site-language).
 */
import AxeBuilder from '@axe-core/playwright'
import { test, expect, type Locator, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { get } from 'node:http'
import { join } from 'node:path'
import { signIn } from './auth'
import { clearPosts, seedPosts, type SeedPost } from './seed'
import { expectNoOverlap, expectTapTarget } from './tap'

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
