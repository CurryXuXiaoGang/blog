/**
 * Proves: blog-admin / 别人打开后台是不存在、站长的登录刚过期.
 * To anyone but the site owner the admin addresses answer as an address with nothing at it does.
 */
import { expect, test, type APIRequestContext, type BrowserContext } from '@playwright/test'
import { resetFakeAuth, signIn, type Kind } from './auth'
import { stubExternalSites } from './external'

type Sent = { path: string; ref: string; method?: string; rsc?: boolean }

const PAIRS: Sent[] = [
  { path: '/write/admin', ref: '/no-such-page' },
  { path: '/write/admin', ref: '/no-such-page', method: 'HEAD' },
  { path: '/write/admin', ref: '/no-such-page', rsc: true },
  { path: '/write/admin/posts', ref: '/no-such/page' },
  { path: '/write/admin/authors', ref: '/no-such/page' },
  { path: '/write/admin/review?id=1', ref: '/no-such/page?id=1' },
  { path: '/write/admin/', ref: '/no-such-page/' },
  { path: '//write/admin', ref: '//no-such-page' },
  { path: '/write//admin', ref: '/no-such//page' },
  { path: '/Write/Admin', ref: '/No-Such-Page' },
  { path: '/write/%61dmin', ref: '/no-such-%70age' },
  { path: '/write%2Fadmin', ref: '/no-such%2Fpage' },
]

/**
 * What differs between any two missing addresses: the address itself, echoed in the page, and the
 * names Next makes up for each answer.
 */
const flat = (body: string) =>
  body
    .replace(/(\\?"c\\?":)\[[^\]]*\](,\\?"q\\?":\\?")[^"\\]*/g, '$1[]$2')
    .replace(/[\w-]{21}(?=[vm]\\?")/g, 'ID')

async function answer(request: APIRequestContext, path: string, sent: Sent) {
  const response = await request.fetch(`http://localhost:3100${path}`, {
    method: sent.method ?? 'GET',
    maxRedirects: 0,
    headers: sent.rsc ? { RSC: '1' } : {},
  })
  const headers = response.headersArray()
  return {
    status: response.status(),
    names: headers.map((h) => h.name.toLowerCase()).sort(),
    policy: headers.find((h) => h.name.toLowerCase() === 'content-security-policy')?.value,
    body: response.status() === 308 ? '' : flat(await response.text()),
  }
}

async function expectAllAbsent(context: BrowserContext) {
  for (const sent of PAIRS) {
    const admin = await answer(context.request, sent.path, sent)
    const nothing = await answer(context.request, sent.ref, sent)
    const label = `${sent.method ?? 'GET'} ${sent.path}${sent.rsc ? ' RSC' : ''}`
    expect(admin, label).toEqual(nothing)
    expect(admin.policy, label).toBeUndefined()
    expect([308, 404], label).toContain(admin.status)
  }
}

test.beforeEach(async ({ context }) => {
  await stubExternalSites(context)
  await resetFakeAuth()
})

test('别人打开后台是不存在 / 没有登录', async ({ context }) => {
  await expectAllAbsent(context)
})

for (const kind of ['stranger', 'reader'] satisfies Kind[]) {
  test(`别人打开后台是不存在 / 登录着的别人（${kind}）`, async ({ context }) => {
    await signIn(context, kind)
    await expectAllAbsent(context)
  })
}

test('别人打开后台是不存在 / 页面所在的内部地址对站长也不存在', async ({ context }) => {
  await signIn(context, 'author')
  for (const path of ['/site-admin', '/site-admin/posts', '/%73ite-admin']) {
    const { status, policy } = await answer(context.request, path, { path, ref: path })
    expect(status, path).toBe(404)
    expect(policy, path).toBeUndefined()
  }
})

test('站长的登录刚过期 / 别人在后台地址下只看到 404，页面一次也不重新载入', async ({
  context,
  page,
}) => {
  await signIn(context, 'stranger', { access: 'expired' })
  let documents = 0
  page.on('request', (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) documents += 1
  })
  const asked = page.waitForResponse('**/api/v1/admin/site')

  await page.goto('/write/admin')
  await asked

  await expect(page.getByRole('heading', { level: 1 })).toHaveText('页面不存在')
  await page.waitForLoadState('networkidle')
  expect(documents).toBe(1)
})
