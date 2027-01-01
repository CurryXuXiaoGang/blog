/**
 * The authoring API through the site: the login cookie, Origin and a long body reach the backend,
 * and the public pages ignore the cookie. The login service is e2e/fake-auth/server.mjs.
 */
import { randomUUID } from 'node:crypto'
import { expect, test, type APIRequestContext } from '@playwright/test'
import { expectSamePage } from './same-page'
import { clearPosts, deleteWorkingCopy, seedPosts } from './seed'

const SITE = 'http://localhost:3100'
/** AUTHOR_ACCOUNT_ID in scripts/e2e.sh. */
const AUTHOR = 'e2e-author'
const POSTS = '/api/v1/admin/posts'
/** 100,000 Chinese characters, varied so that a lost or moved piece shows. */
const LONG_BODY = Array.from({ length: 100_000 }, (_, i) =>
  String.fromCodePoint(0x4e00 + (i % 20_000)),
).join('')
const ARTICLE = { slug: 'e2e-long', title: '长文', summary: '摘要', bodyMarkdown: LONG_BODY }

async function cookieOf(request: APIRequestContext, sub: string): Promise<string> {
  const response = await request.get(`http://127.0.0.1:5175/e2e/token?sub=${sub}`)
  return `cx_access=${((await response.json()) as { token: string }).token}`
}

test.describe('写请求只接受本站来源 / 经站点访问写作接口', () => {
  const refusals = [
    {
      name: '其他来源',
      headers: async () => ({ Origin: 'https://evil.example' }),
      status: 403,
      code: 'origin_not_allowed',
    },
    {
      name: '没有登录 Cookie',
      headers: async () => ({ Origin: SITE }),
      status: 401,
      code: 'unauthenticated',
    },
    {
      name: '另一个账号的有效令牌',
      headers: async (request: APIRequestContext) => ({
        Origin: SITE,
        Cookie: await cookieOf(request, 'someone-else'),
      }),
      status: 403,
      code: 'not_author',
    },
  ]
  for (const { name, headers, status, code } of refusals) {
    test(name, async ({ request }) => {
      const response = await request.put(`${POSTS}/${randomUUID()}`, {
        headers: await headers(request),
        data: { version: 1, ...ARTICLE },
      })

      expect(response.status()).toBe(status)
      expect(((await response.json()) as { code: string }).code).toBe(code)
      expect(response.headers()['cache-control']).toBe('private, no-store')
    })
  }

  test('本站来源保存 10 万汉字正文后逐字读回', async ({ request }) => {
    const id = randomUUID()
    const headers = { Origin: SITE, Cookie: await cookieOf(request, AUTHOR) }
    try {
      const created = await request.post(POSTS, { headers, data: { id } })
      expect(created.status()).toBe(201)
      const saved = await request.put(`${POSTS}/${id}`, {
        headers,
        data: { version: 1, ...ARTICLE },
      })
      expect(saved.status()).toBe(200)

      const read = await request.get(`${POSTS}/${id}`, { headers })

      expect(read.status()).toBe(200)
      expect(((await read.json()) as { bodyMarkdown: string }).bodyMarkdown).toBe(LONG_BODY)
    } finally {
      deleteWorkingCopy(id)
    }
  })
})

test.describe('只在需要身份的接口读取登录 Cookie / 作者带登录状态看文章', () => {
  test.beforeAll(() => {
    clearPosts()
    seedPosts([{ slug: 'e2e-private', title: '隐私样例', publishedAt: '2026-01-01T00:00:00Z' }])
  })
  test.afterAll(() => clearPosts())

  for (const path of ['/', '/posts/e2e-private/']) {
    test(`${path} 与不带时相同，没有写作入口`, async ({ request }) => {
      const anonymous = await request.get(path)
      const headers = { Cookie: await cookieOf(request, AUTHOR) }
      const signedIn = await request.get(path, { headers })

      expect(anonymous.status()).toBe(200)
      expect(signedIn.status()).toBe(200)
      const html = await signedIn.text()
      expectSamePage(html, await anonymous.text())
      expect(html).toContain('隐私样例')
      expect(html).not.toMatch(/href="[^"]*\/(write|admin)\b/)
    })

    test(`${path} 带任意 cx_access 时照常打开，正文不变`, async ({ request }) => {
      const main = (html: string) => /<main id="main">[\s\S]*<\/main>/.exec(html)?.[0]
      const anonymous = await request.get(path)
      const withCookie = await request.get(path, { headers: { Cookie: 'cx_access=anything' } })

      expect(anonymous.status()).toBe(200)
      expect(withCookie.status()).toBe(200)
      expect(main(await anonymous.text())).toContain('隐私样例')
      expect(main(await withCookie.text())).toBe(main(await anonymous.text()))
    })
  }
})
