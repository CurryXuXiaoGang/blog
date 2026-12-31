/**
 * e2e tests for article addresses: 301, 404 and 503 status codes (post-reading).
 */
import { test, expect, type APIRequestContext } from '@playwright/test'
import { clearPosts, compose, renameSlug, seedPosts } from './seed'

const UNREADABLE = '文章暂时读不出来，请稍后重试'
const AGENTS = {
  浏览器: undefined,
  爬虫: 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
}
const PUBLISHED_AT = '2026-12-20T04:00:00Z'

test.afterEach(() => clearPosts())

const get = (request: APIRequestContext, path: string) => request.get(path, { maxRedirects: 0 })

/** The redirect stays on the host the reader asked for. */
function target(location: string | undefined, baseURL: string | undefined): string {
  expect(location).toBeTruthy()
  const url = new URL(location!, baseURL)
  expect(url.host).toBe(new URL(baseURL!).host)
  return `${url.pathname}${url.search}`
}

// ─── 文章地址与旧地址跳转 ──────────────────────────────────────────────────────

test('文章地址与旧地址跳转 / 旧地址 301', async ({ request, baseURL }) => {
  seedPosts([{ slug: 'a', title: '改过两次名', publishedAt: PUBLISHED_AT }])
  renameSlug('a', 'b')
  renameSlug('b', 'c')

  for (const [path, expected] of [
    ['/posts/a/?from=x', '/posts/c/?from=x'],
    ['/posts/b', '/posts/c/'],
    ['/posts/c?from=x', '/posts/c/?from=x'],
  ] as const) {
    const res = await get(request, path)
    expect(res.status(), path).toBe(301)
    expect(target(res.headers()['location'], baseURL), path).toBe(expected)
    expect(res.headers()['cache-control'], path).toBe('no-cache')
  }

  const current = await get(request, '/posts/c/')
  expect(current.status()).toBe(200)
  expect(await current.text()).toContain('改过两次名')
})

test('文章地址与旧地址跳转 / 健康检查与其他地址不受影响', async ({ request, baseURL }) => {
  expect((await get(request, '/healthz')).status()).toBe(200)

  const login = await get(request, '/login/')
  expect(login.status()).toBe(308)
  expect(target(login.headers()['location'], baseURL)).toBe('/login')

  const api = await get(request, '/api/v1/posts/')
  expect(api.status()).toBe(308)
  expect(api.headers()['location']).not.toContain('127.0.0.1')
  expect(target(api.headers()['location'], baseURL)).toBe('/api/v1/posts')
})

test('文章地址与旧地址跳转 / 双斜杠开头的地址不会跳到站外', async ({ request, baseURL }) => {
  // A relative '//other.example/' would itself be resolved to that host, so send it in full.
  const address = `${baseURL}//other.example/`
  const res = await request.get(address, { maxRedirects: 0 })
  const location = res.headers()['location']

  expect(res.status()).toBe(308)
  expect(location).toBeDefined()
  expect(new URL(location!, address).host).toBe(new URL(baseURL!).host)
})

// ─── 不存在与未公开的文章返回 404 ──────────────────────────────────────────────

for (const [name, userAgent] of Object.entries(AGENTS)) {
  test.describe(`不存在与未公开的文章返回 404 / ${name}`, () => {
    test.use(userAgent ? { userAgent } : {})

    test('不存在的地址、草稿与下线文章', async ({ page, request }) => {
      seedPosts([
        { slug: 'draft', title: '草稿', status: 'draft' },
        { slug: 'older', title: '下线', status: 'unpublished', publishedAt: PUBLISHED_AT },
      ])
      renameSlug('older', 'gone')

      /** What the reader sees at an address that never existed. */
      const seen = async (path: string) => {
        const response = await page.goto(path)
        expect.soft(response?.status(), path).toBe(404)
        // The header's account entry comes after the page: read once it is there, every time.
        const nav = page.getByRole('navigation', { name: '主导航' })
        await expect(nav.getByRole('link', { name: '登录' })).toBeVisible()
        return { title: await page.title(), text: await page.locator('body').innerText() }
      }
      const never = await seen('/posts/never-existed/')

      for (const path of [
        '/posts/nope/',
        '/posts/nope',
        '/posts/draft/',
        '/posts/gone/',
        '/posts/older/',
      ]) {
        const res = await get(request, path)
        expect.soft(res.status(), path).toBe(404)
        expect.soft(res.headers()['location'], path).toBeUndefined()

        const response = await page.goto(path)
        expect.soft(response?.status(), path).toBe(404)
        await expect(page.locator('h1')).toHaveText('页面不存在')
        expect.soft(await seen(path), path).toEqual(never)
      }
    })

    test('不合法的 slug', async ({ page }) => {
      const response = await page.goto('/posts/A_B/')
      expect(response?.status()).toBe(404)
      await expect(page.locator('h1')).toHaveText('页面不存在')
    })
  })
}

// ─── 文章读取失败 ──────────────────────────────────────────────────────────────

test('文章读取失败 / 接口不可用时 503，恢复后重试', async ({ page }) => {
  // Stopping and restarting a container, with its health check, takes a while.
  test.setTimeout(120_000)
  seedPosts([{ slug: 'a', title: '恢复后能看到', publishedAt: PUBLISHED_AT }])
  const retry = page.getByRole('main').getByRole('link', { name: '重试' })

  compose(['stop', 'api'])
  try {
    const response = await page.goto('/posts/a/')

    expect(response?.status()).toBe(503)
    await expect(page.getByText(UNREADABLE)).toBeVisible()
    await expect(page.getByText('页面不存在')).toHaveCount(0)
    await expect(retry).toHaveAttribute('href', '/posts/a/')

    await page.goto('/posts/a/?from=x')
    await expect(retry).toHaveAttribute('href', '/posts/a/?from=x')
  } finally {
    compose(['up', '-d', '--wait', 'api'])
  }

  const [response] = await Promise.all([
    page.waitForResponse((res) => new URL(res.url()).pathname === '/posts/a/'),
    retry.click(),
  ])
  expect(response.status()).toBe(200)
  await expect(page).toHaveURL(/\/posts\/a\/\?from=x$/)
  await expect(page.locator('h1')).toHaveText('恢复后能看到')
})

// ─── 接口地址不带出内部地址 ────────────────────────────────────────────────────

test('文章地址与旧地址跳转 / 编码斜杠结尾的接口地址不跳到内部地址', async ({ request }) => {
  for (const path of ['/api/v1/posts%2F', '/api/v1/posts/a%2F']) {
    const res = await get(request, path)

    expect.soft(res.status(), path).toBe(404)
    expect.soft(JSON.stringify(res.headers()), path).not.toContain('127.0.0.1')
    expect.soft(await res.text(), path).not.toContain('127.0.0.1')
  }
})
