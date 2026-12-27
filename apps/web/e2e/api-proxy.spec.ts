// Proves: site-deployment / 博客后端经站点域名访问
// 路径相对 baseURL（站点），请求经 next 的 rewrites 到达后端。
import { test, expect, type APIResponse } from '@playwright/test'

function expectProblem404(response: APIResponse) {
  expect(response.status()).toBe(404)
  expect(response.headers()['content-type']).toMatch(/^application\/problem\+json/)
}

test('博客后端经站点域名访问__就绪检查经站点域名返回成功', async ({ request }) => {
  const response = await request.get('/api/readyz')
  expect(response.status()).toBe(200)
  expect(await response.text()).toBe('{"status":"ok"}')
  expect(response.headers()['cache-control']).toBe('no-store')
})

test('博客后端经站点域名访问__接口路径由后端应答', async ({ request }) => {
  expectProblem404(await request.get('/api/v1/no-such-thing'))
  expectProblem404(await request.post('/api/v1/auth/login'))
})

test('博客后端经站点域名访问__后端的其他地址不暴露', async ({ request }) => {
  for (const path of ['/api/healthz', '/api/docs', '/api/openapi.json']) {
    const response = await request.get(path)
    expect(response.status(), path).toBe(404)
  }
})
