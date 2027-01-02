/**
 * Who sees what on the writing pages (post-authoring, integration-curryxu): the empty shell, the
 * identity notices, renewing an expired login, and the header that forbids framing.
 */
import { randomUUID } from 'node:crypto'
import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { refreshCount, resetFakeAuth, signIn } from './auth'
import { clearPosts, clearWorkingCopies, seedPosts, setViews } from './seed'

const SITE = 'http://localhost:3100'
const AUTH = 'http://localhost:5175'
const LIST_REQUEST = '**/api/v1/admin/posts?*'
// Each with words only its content has: a page that could not read it still answers 200 with its
// heading, and has no link to find either.
const PUBLIC_PAGES = [
  ['/', '公开样例'],
  ['/posts/e2e-public/', '公开样例'],
  ['/tags', '样例'],
  [`/tags?${new URLSearchParams({ name: '样例' })}`, '公开样例'],
  // A category: it shares the home page's layout.
  [`/tags?${new URLSearchParams({ name: 'AI' })}`, '公开样例'],
  ['/archive', '公开样例'],
  ['/ranking', '公开样例'],
] as const
/** The list pages, which have the link once somebody is signed in: home, a category, the ranking. */
const WITH_ENTRY = new Set<string>([
  '/',
  `/tags?${new URLSearchParams({ name: 'AI' })}`,
  '/ranking',
])

// The header has a 「登录」 of its own when signed out, so the page's notices are looked for
// everywhere outside it, and the header's entry is checked by itself.
const loginLink = (page: Page) => page.locator(`a[href^="${AUTH}/login"]:not(body > header a)`)
const headerLoginLinks = (page: Page) => page.locator(`body > header a[href^="${AUTH}/login"]`)
const headerAccountLinks = (page: Page) => page.locator(`body > header a[href="${AUTH}/account"]`)
const next = (page: Page) => encodeURIComponent(page.url())

/** Settled on 「登录」: one link in the wide navigation and one in the menu, both back to here. */
async function expectHeaderSignedOut(page: Page): Promise<void> {
  await expect(page.getByRole('banner').getByRole('link', { name: '登录' })).toBeVisible()
  await expect(headerLoginLinks(page)).toHaveCount(2)
  for (const link of await headerLoginLinks(page).all()) {
    await expect(link).toHaveAttribute('href', `${AUTH}/login?next=${next(page)}`)
  }
}

/** Settled on 「账号」: the same two places, and no login link among them. */
async function expectHeaderSignedIn(page: Page): Promise<void> {
  await expect(page.getByRole('banner').getByRole('link', { name: '账号' })).toBeVisible()
  await expect(headerAccountLinks(page)).toHaveCount(2)
  await expect(headerLoginLinks(page)).toHaveCount(0)
}

async function authorCookie(request: APIRequestContext): Promise<string> {
  const response = await request.get('http://127.0.0.1:5175/e2e/token?sub=e2e-author')
  return `cx_access=${((await response.json()) as { token: string }).token}`
}

async function seedDraft(request: APIRequestContext, title: string): Promise<void> {
  const response = await request.post('/api/v1/admin/posts', {
    headers: { Origin: SITE, Cookie: await authorCookie(request) },
    data: { id: randomUUID(), title },
  })
  expect(response.status()).toBe(201)
}

test.beforeEach(async ({ request }) => {
  clearPosts()
  clearWorkingCopies()
  seedPosts([
    {
      slug: 'e2e-public',
      title: '公开样例',
      publishedAt: '2026-01-01T00:00:00Z',
      tags: ['样例', 'AI'],
    },
  ])
  await seedDraft(request, '秘密草稿')
  await resetFakeAuth()
})

test.afterAll(() => {
  clearPosts()
  clearWorkingCopies()
})

test.describe('写作页面外壳与收录', () => {
  test('带与不带登录 Cookie 的初始页面', async ({ request }) => {
    const main = (html: string) => /<main id="main">[\s\S]*<\/main>/.exec(html)?.[0]
    const anonymous = await request.get('/write')
    const signedIn = await request.get('/write', {
      headers: { Cookie: await authorCookie(request) },
    })

    expect(anonymous.status()).toBe(200)
    expect(signedIn.status()).toBe(200)
    const [without, withCookie] = [await anonymous.text(), await signedIn.text()]
    expect(main(withCookie)).toContain('写作')
    expect(main(withCookie)).toBe(main(without))
    for (const html of [without, withCookie]) {
      expect(html).not.toContain('秘密草稿')
      expect(html).toContain('<meta name="robots" content="noindex, nofollow"/>')
    }
  })

  test('图片页不收录', async ({ request }) => {
    const response = await request.get('/write/images')

    expect(response.status()).toBe(200)
    const html = await response.text()
    expect(html).not.toContain('秘密草稿')
    expect(html).toContain('<meta name="robots" content="noindex, nofollow"/>')
  })

  test('公开页面没有入口', async ({ page }) => {
    // Without a read the ranking lists nothing.
    setViews('e2e-public', 3)
    for (const [path, content] of PUBLIC_PAGES) {
      expect((await page.goto(path))?.status(), path).toBe(200)
      await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible()
      await expect(page.getByRole('main'), path).toContainText(content)
      // Counted only once the header has settled: before that nothing could have appeared yet.
      await expectHeaderSignedOut(page)
      await expect(page.locator('a[href*="/write"]')).toHaveCount(0)
    }
  })

  test('登录后只有首页有一个入口', async ({ context, page }) => {
    setViews('e2e-public', 3)
    await signIn(context, 'author')
    for (const [path, content] of [
      ...PUBLIC_PAGES,
      [`/search?${new URLSearchParams({ q: '公开' })}`, '公开样例'],
      ['/authors/curry/', '公开样例'],
      ['/subscribe', '订阅'],
    ] as const) {
      expect((await page.goto(path))?.status(), path).toBe(200)
      await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible()
      await expect(page.getByRole('main'), path).toContainText(content)
      await expectHeaderSignedIn(page)
      const entries = WITH_ENTRY.has(path) ? 1 : 0
      await expect(page.locator('a[href*="/write"]'), path).toHaveCount(entries)
      await expect(page.locator('main a[href="/write"]'), path).toHaveCount(entries)
    }
  })
})

test.describe('写作页面不许被嵌入', () => {
  test('写作页面不许被嵌入_四个写作页面带响应头', async ({ request }) => {
    const pages = ['/write', `/write/edit?id=${randomUUID()}`, '/write/images', '/write/profile']
    for (const path of pages) {
      const response = await request.get(path)
      expect(response.headers()['content-security-policy'], path).toBe("frame-ancestors 'none'")
    }
  })

  test('写作页面不许被嵌入_其他页面不受影响', async ({ request }) => {
    for (const path of ['/', '/posts/e2e-public/', '/api/v1/posts']) {
      const response = await request.get(path)
      expect(response.status(), path).toBe(200)
      expect(response.headers()['content-security-policy'], path).toBeUndefined()
    }
  })
})

test.describe('需要登录时给登录链接', () => {
  test('未登录打开写作页', async ({ page }) => {
    await page.goto('/write')

    await expect(page.getByText('需要登录')).toBeVisible()
    expect(page.url()).toBe(`${SITE}/write`)
    await expectHeaderSignedOut(page)
    await expect(loginLink(page)).toHaveAttribute('href', `${AUTH}/login?next=${next(page)}`)
    await expect(loginLink(page)).toHaveCSS('text-decoration-line', 'underline')
    await expect(page.getByRole('main')).not.toContainText('秘密草稿')
    await expect(page.getByRole('link', { name: '写新文章' })).toHaveCount(0)
  })
})

test.describe('写作页面的登录服务地址可配置', () => {
  test('本机联调地址：续期请求与链接都指向配置的地址', async ({ page }) => {
    const renewal = page.waitForRequest((request) => request.url().includes('/api/auth/refresh'))
    await page.goto('/write')

    expect((await renewal).url()).toBe(`${AUTH}/api/auth/refresh`)
    await expectHeaderSignedOut(page)
    await expect(loginLink(page)).toHaveCount(1)
  })
})

test.describe('写作页面静默续期', () => {
  test('续期后继续读取：页面不跳转', async ({ context, page }) => {
    await signIn(context, 'author', { access: 'expired' })

    await page.goto('/write')

    await expect(page.getByRole('main')).toContainText('秘密草稿')
    expect(page.url()).toBe(`${SITE}/write`)
    expect(await refreshCount()).toBe(1)
  })

  test('续期后仍 401', async ({ context, page }) => {
    await signIn(context, 'author', { access: 'none', session: 'stale' })

    await page.goto('/write')

    await expect(page.getByText('登录状态无法确认')).toBeVisible()
    await expect(page.getByRole('button', { name: '重试' })).toBeVisible()
    await expectHeaderSignedIn(page)
    await expect(loginLink(page)).toHaveCount(0)
    expect(await refreshCount()).toBe(1)
  })
})

test.describe('续期只做一次', () => {
  test('账号请求的 401 晚到', async ({ context, page }) => {
    await signIn(context, 'author', { access: 'none', session: 'stale' })
    // Asked at once, answered late: after the list has renewed.
    await context.route('**/api/v1/admin/me', async (route) => {
      const response = await route.fetch()
      await new Promise((resolve) => setTimeout(resolve, 2000))
      await route.fulfill({ response })
    })
    let asked = 0
    page.on('response', (response) => {
      if (response.url().endsWith('/api/v1/admin/me')) asked += 1
    })

    await page.goto('/write')

    await expect(page.getByText('登录状态无法确认')).toBeVisible()
    await expect.poll(() => asked, { timeout: 15_000 }).toBe(2)
    expect(await refreshCount()).toBe(1)
  })
})

test.describe('未过两步验证时给链接', () => {
  test('打开写作页', async ({ context, page }) => {
    await signIn(context, 'no-mfa')

    await page.goto('/write')

    await expect(page.getByText('需要两步验证')).toBeVisible()
    await expect(page.getByText(/如果刚开启，请重新登录一次/)).toBeVisible()
    await expectHeaderSignedIn(page)
    await expect(loginLink(page)).toHaveAttribute('href', `${AUTH}/login?mfa=1&next=${next(page)}`)
    await expect(loginLink(page)).toHaveCSS('text-decoration-line', 'underline')
    expect(page.url()).toBe(`${SITE}/write`)
    await expect(page.getByRole('main')).not.toContainText('秘密草稿')
    expect(await refreshCount()).toBe(0)
  })
})

test.describe('身份不够时的页面', () => {
  test('不是作者', async ({ context, page }) => {
    await signIn(context, 'stranger')

    await page.goto('/write')

    await expect(page.getByText('这个账号没有写作权限')).toBeVisible()
    await expect(page.getByRole('main').getByRole('link')).toHaveCount(1)
    await expect(page.getByRole('main').getByRole('link')).toHaveAttribute('href', '/')
    await expect(page.getByRole('main').getByRole('link')).toHaveCSS(
      'text-decoration-line',
      'underline',
    )
    await expect(page.getByRole('main')).not.toContainText('秘密草稿')
  })
})

test.describe('身份无法确认时可重试', () => {
  test('公钥取不到', async ({ context, page }) => {
    await signIn(context, 'author')
    // The fake login service cannot make the api lose its key, so the answer is faked here.
    await page.route(LIST_REQUEST, (route) =>
      route.fulfill({
        status: 503,
        contentType: 'application/problem+json',
        body: JSON.stringify({ status: 503, code: 'auth_unavailable' }),
      }),
    )
    await page.goto('/write')

    await expect(page.getByText('暂时无法确认身份')).toBeVisible()
    await expectHeaderSignedIn(page)
    await expect(loginLink(page)).toHaveCount(0)
    await page.unroute(LIST_REQUEST)
    await page.getByRole('button', { name: '重试' }).click()

    await expect(page.getByRole('main')).toContainText('秘密草稿')
  })

  test('续期接口出错', async ({ context, page }) => {
    await signIn(context, 'author', { access: 'none', session: 'down' })

    await page.goto('/write')

    await expect(page.getByText('暂时无法确认身份')).toBeVisible()
    await expectHeaderSignedOut(page)
    await expect(loginLink(page)).toHaveCount(0)
  })
})
