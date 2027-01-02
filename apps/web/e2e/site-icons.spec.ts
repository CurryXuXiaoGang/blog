/**
 * e2e tests for the site icons (site-shell). Only the request fixture: the subject is the HTML
 * and the files as the server sends them.
 */
import { createHash } from 'node:crypto'
import { test, expect, type APIRequestContext } from '@playwright/test'
import { clearAuthors, clearPosts, compose, seedAuthor, seedPosts } from './seed'

const ICONS = [
  {
    rel: 'icon',
    href: /^\/favicon\.ico\?favicon\.[0-9a-z_~-]+\.ico$/,
    sizes: '48x48',
    type: 'image/x-icon',
    sha256: 'f04cc84721ee0b804993c78581bbf79e31219ea251188ec1858b970ea01c529e',
  },
  {
    rel: 'icon',
    href: /^\/icon\.svg\?icon\.[0-9a-z_~-]+\.svg$/,
    sizes: 'any',
    type: 'image/svg+xml',
    sha256: '96d8be7e43404304d3d6c81c5b924e1d96b2cc696579f9796402abf61b661d60',
  },
  {
    rel: 'apple-touch-icon',
    href: /^\/apple-icon\.png\?apple-icon\.[0-9a-z_~-]+\.png$/,
    sizes: '180x180',
    type: 'image/png',
    sha256: 'c7ed9e1342ec5ec8232a57bf844e6c78ea582df53652bdb78036f76a453bf94e',
  },
] as const

const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')

/** The attributes of the icon links in <head>, in the order the page declares them. */
function iconLinks(html: string): Record<string, string>[] {
  const head = /<head[^>]*>([\s\S]*?)<\/head>/.exec(html)?.[1] ?? ''
  return [...head.matchAll(/<link\b[^>]*>/g)]
    .map(([tag]) =>
      Object.fromEntries(
        [...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, name, value]) => [name, value]),
      ),
    )
    .filter((link) => link['rel']?.includes('icon'))
}

function expectIcons(html: string, page: string): void {
  const links = iconLinks(html)
  expect(links, page).toHaveLength(ICONS.length)
  ICONS.forEach(({ rel, href, sizes, type }, i) => {
    expect(links[i], page).toMatchObject({ rel, sizes, type })
    expect(links[i]!['href'], page).toMatch(href)
  })
}

async function expectPage(request: APIRequestContext, path: string, status: number) {
  const res = await request.get(path, { maxRedirects: 0 })
  expect(res.status(), path).toBe(status)
  expectIcons(await res.text(), path)
}

test('页面带站点图标 / 首页、列表与写作页声明三个图标', async ({ request }) => {
  for (const path of [
    '/',
    '/archive',
    '/tags',
    '/search',
    '/subscribe',
    '/me',
    '/write',
    '/write/edit',
    '/write/images',
    '/write/profile',
    '/write/data',
  ]) {
    await expectPage(request, path, 200)
  }
})

test.describe('要数据的页面', () => {
  test.afterEach(() => {
    clearPosts()
    clearAuthors()
  })

  test('页面带站点图标 / 文章页与作者主页声明三个图标', async ({ request }) => {
    seedAuthor({ userId: 'icon-writer', handle: 'icon-writer', name: '另一位作者' })
    // only a writer with a public post has a page others can open
    seedPosts([
      { slug: 'a', title: '带图标的文章', publishedAt: '2026-12-20T04:00:00Z' },
      {
        slug: 'theirs',
        title: '另一位作者的文章',
        publishedAt: '2026-12-19T04:00:00Z',
        userId: 'icon-writer',
      },
    ])

    await expectPage(request, '/posts/a/', 200)
    await expectPage(request, '/authors/icon-writer/', 200)
  })

  test('页面带站点图标 / 读不出来时', async ({ request }) => {
    // Stopping and restarting a container, with its health check, takes a while.
    test.setTimeout(120_000)
    seedPosts([{ slug: 'a', title: '读不出来', publishedAt: '2026-12-20T04:00:00Z' }])

    compose(['stop', 'api'])
    try {
      await expectPage(request, '/posts/a/', 503)
      expect((await request.get('/favicon.ico', { maxRedirects: 0 })).status()).toBe(200)
    } finally {
      compose(['up', '-d', '--wait', 'api'])
    }
  })
})

test('页面带站点图标 / 页面不存在时', async ({ request }) => {
  await expectPage(request, '/no-such-page', 404)
})

test('页面带站点图标 / 取图标文件', async ({ request }) => {
  const links = iconLinks(await (await request.get('/')).text())
  expect(links).toHaveLength(ICONS.length)

  for (const [i, icon] of ICONS.entries()) {
    const href = links[i]!['href']!
    const res = await request.get(href, { maxRedirects: 0 })
    expect(res.status(), href).toBe(200)
    expect(res.headers()['content-type'], href).toBe(icon.type)
    expect(sha256(await res.body()), href).toBe(icon.sha256)
  }
})

test('页面带站点图标 / 浏览器自己请求 /favicon.ico', async ({ request }) => {
  const res = await request.get('/favicon.ico', { maxRedirects: 0 })

  expect(res.status()).toBe(200)
  expect(res.headers()['content-type']).toBe('image/x-icon')
  expect(sha256(await res.body())).toBe(ICONS[0].sha256)
  const cacheControl = res.headers()['cache-control'] ?? ''
  expect(cacheControl).not.toContain('immutable')
  const maxAge = /max-age=(\d+)/.exec(cacheControl)?.[1]
  expect(maxAge, cacheControl).toBeDefined()
  expect(Number(maxAge)).toBeLessThanOrEqual(86400)
})
