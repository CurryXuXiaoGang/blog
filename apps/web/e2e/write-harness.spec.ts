/**
 * The test base of the writing pages (integration-curryxu / 写作页面的登录服务地址可配置): a browser
 * on the site can renew its login against the fake login service and write through the authoring API.
 */
import { randomUUID } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { refreshCount, resetFakeAuth, signIn } from './auth'
import { clearWorkingCopies, deleteWorkingCopy } from './seed'

const REFRESH = 'http://localhost:5175/api/auth/refresh'
const POSTS = '/api/v1/admin/posts'

/** A request made by the page itself, so that the browser adds the cookies and Origin. */
function send(page: Page, url: string, method = 'GET', body?: unknown) {
  return page.evaluate(
    async ([url, method, body]) => {
      const response = await fetch(url, {
        method,
        credentials: 'include',
        ...(body ? { headers: { 'Content-Type': 'application/json' }, body } : {}),
      })
      const answer = (await response.json()) as { code?: string }
      return { status: response.status, code: answer.code }
    },
    [url, method, body === undefined ? '' : JSON.stringify(body)] as const,
  )
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
})

test('静默续期_假续期接口换发令牌', async ({ context, page }) => {
  await signIn(context, 'author', { access: 'expired' })

  expect((await send(page, REFRESH, 'POST')).status).toBe(200)
  expect((await send(page, POSTS)).status).toBe(200)
})

test('静默续期_过期的访问令牌被后端拒绝', async ({ context, page }) => {
  await signIn(context, 'author', { access: 'expired' })

  expect(await send(page, POSTS)).toEqual({ status: 401, code: 'unauthenticated' })
})

test('浏览器写请求带本站 Origin', async ({ context, page }) => {
  await signIn(context, 'author')
  const id = randomUUID()
  try {
    expect((await send(page, POSTS, 'POST', { id })).status).toBe(201)
  } finally {
    deleteWorkingCopy(id)
  }
})

test('两步验证_未通过两步验证的令牌得 403', async ({ context, page }) => {
  await signIn(context, 'no-mfa')

  expect(await send(page, POSTS)).toEqual({ status: 403, code: 'mfa_required' })
})

test('身份不够_另一个账号续期后得 403', async ({ context, page }) => {
  await signIn(context, 'stranger', { access: 'none' })

  expect((await send(page, REFRESH, 'POST')).status).toBe(200)
  expect(await send(page, POSTS)).toEqual({ status: 403, code: 'not_author' })
})

test('两步验证_续期不会补上两步验证', async ({ context, page }) => {
  await signIn(context, 'no-mfa', { access: 'none' })

  expect((await send(page, REFRESH, 'POST')).status).toBe(200)
  expect(await send(page, POSTS)).toEqual({ status: 403, code: 'mfa_required' })
})

test('静默续期_续期成功但令牌仍被拒绝', async ({ context, page }) => {
  await signIn(context, 'author', { access: 'none', session: 'stale' })

  expect((await send(page, REFRESH, 'POST')).status).toBe(200)
  expect((await send(page, POSTS)).status).toBe(401)
})

for (const { name, session, status } of [
  { name: '会话已失效', session: 'expired', status: 401 },
  { name: '登录服务不可用', session: 'down', status: 503 },
  { name: '没有刷新 Cookie', session: undefined, status: 401 },
]) {
  test(`静默续期_${name}时续期得 ${status}`, async ({ context, page }) => {
    if (session) await signIn(context, 'author', { access: 'none', session })

    expect((await send(page, REFRESH, 'POST')).status).toBe(status)
  })
}

test('静默续期_续期次数可查询与清零', async ({ context, page }) => {
  await signIn(context, 'author')
  await resetFakeAuth()

  await send(page, REFRESH, 'POST')
  await send(page, REFRESH, 'POST')
  expect(await refreshCount()).toBe(2)

  await resetFakeAuth()
  expect(await refreshCount()).toBe(0)
})

test('文章管理列表_清空工作稿后列表为空', async ({ context, page }) => {
  await signIn(context, 'author')
  expect((await send(page, POSTS, 'POST', { id: randomUUID() })).status).toBe(201)

  clearWorkingCopies()

  const total = await page.evaluate(
    async (url) => ((await (await fetch(url)).json()) as { total: number }).total,
    POSTS,
  )
  expect(total).toBe(0)
})
