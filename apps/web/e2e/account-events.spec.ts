// Proves: integration-curryxu / 接收账号注销通知、拒绝不合格的注销通知
// The login service calls the site's address; it is e2e/fake-auth/server.mjs here.
import { expect, test, type APIRequestContext } from '@playwright/test'

const URL = '/api/v1/internal/account-events'

async function bearer(request: APIRequestContext, query: string) {
  const response = await request.get(`http://127.0.0.1:5175/e2e/token?sub=e2e-deleted${query}`)
  return { Authorization: `Bearer ${((await response.json()) as { token: string }).token}` }
}

test('接收账号注销通知__合格通知经站点地址送达', async ({ request }) => {
  const headers = await bearer(request, '&aud=blog-events&type=account.deleted')

  const response = await request.post(URL, { headers })

  expect(response.status()).toBe(204)
  expect(await response.text()).toBe('')
})

const refusals = [
  { name: '伪造或不合格的令牌（不带令牌）', headers: async () => ({}) },
  { name: '拿访问令牌冒充', headers: (request: APIRequestContext) => bearer(request, '') },
]
for (const { name, headers } of refusals) {
  test(`拒绝不合格的注销通知__${name}`, async ({ request }) => {
    const response = await request.post(URL, { headers: await headers(request) })

    expect(response.status()).toBe(401)
    expect(response.headers()['content-type']).toMatch(/^application\/problem\+json/)
  })
}
