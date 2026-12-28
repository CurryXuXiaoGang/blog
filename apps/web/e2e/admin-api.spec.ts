/**
 * The authoring API through the site: the login cookie and Origin reach the backend, and the
 * public pages ignore the cookie. The login service is unreachable here (scripts/e2e.sh).
 */
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto'
import { expect, test, type APIRequestContext } from '@playwright/test'
import { clearPosts, seedPosts } from './seed'

const SITE = 'https://blog.curryxu.com'

/** Well formed and signed, so that only the public key is missing to check it. */
function makeToken(): string {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const encode = (part: object) => Buffer.from(JSON.stringify(part)).toString('base64url')
  const exp = Math.floor(Date.now() / 1000) + 900
  const signed = [
    encode({ alg: 'RS256', typ: 'JWT', kid: 'e2e' }),
    encode({ iss: 'http://127.0.0.1:9', aud: 'curryxu', sub: '900000000123', exp }),
  ].join('.')
  return `${signed}.${sign('RSA-SHA256', Buffer.from(signed), privateKey).toString('base64url')}`
}

/** A long article, saved through the site. */
function save(request: APIRequestContext, headers: Record<string, string>) {
  return request.put(`/api/v1/admin/posts/${randomUUID()}`, {
    headers,
    data: {
      version: 1,
      slug: 'e2e-long',
      title: '长文',
      summary: '摘要',
      bodyMarkdown: '字'.repeat(100_000),
    },
  })
}

test.describe('经站点访问写作接口', () => {
  const refusals = [
    {
      name: '其他来源',
      headers: () => ({ Origin: 'https://evil.example' }),
      status: 403,
      code: 'origin_not_allowed',
    },
    {
      name: '没有登录 Cookie',
      headers: () => ({ Origin: SITE }),
      status: 401,
      code: 'unauthenticated',
    },
    {
      name: '带令牌而登录服务不可达',
      headers: () => ({ Origin: SITE, Cookie: `cx_access=${makeToken()}` }),
      status: 503,
      code: 'auth_unavailable',
    },
  ]
  for (const { name, headers, status, code } of refusals) {
    test(name, async ({ request }) => {
      const response = await save(request, headers())

      expect(response.status()).toBe(status)
      expect(((await response.json()) as { code: string }).code).toBe(code)
      expect(response.headers()['cache-control']).toBe('private, no-store')
    })
  }
})

test.describe('带登录 Cookie 阅读', () => {
  test.beforeAll(() => {
    clearPosts()
    seedPosts([{ slug: 'e2e-private', title: '隐私样例', publishedAt: '2026-01-01T00:00:00Z' }])
  })
  test.afterAll(() => clearPosts())

  for (const path of ['/', '/posts/e2e-private/']) {
    test(`${path} 与不带时相同，没有写作入口`, async ({ request }) => {
      const anonymous = await request.get(path)
      const signedIn = await request.get(path, { headers: { Cookie: `cx_access=${makeToken()}` } })

      expect(anonymous.status()).toBe(200)
      expect(signedIn.status()).toBe(200)
      const html = await signedIn.text()
      expect(html).toBe(await anonymous.text())
      expect(html).toContain('隐私样例')
      expect(html).not.toMatch(/href="[^"]*\/(write|admin)\b/)
    })
  }
})
