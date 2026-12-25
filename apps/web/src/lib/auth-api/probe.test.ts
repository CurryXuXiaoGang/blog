// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { startAuthStub } from '@/testing/auth-stub/server'
import type { AuthStub } from '@/testing/auth-stub/server'
import { createAuthApi } from '@/lib/auth-api'
import { probeLegalDocument } from './probe'

let stub: AuthStub

beforeAll(async () => {
  stub = await startAuthStub()
})

afterAll(async () => {
  await stub.close()
})

beforeEach(() => {
  stub.reset()
})

describe('协议页面 / 协议内容无法加载（拦截层判定）', () => {
  it('文档可取时返回 "ok"', async () => {
    stub.setLegal({ version: '2026-12-03', terms: '<p>Terms</p>', privacy: '<p>Privacy</p>' })
    const api = createAuthApi({ baseUrl: stub.baseUrl })
    const result = await probeLegalDocument(api, 'terms', { clientIp: null })
    expect(result).toBe('ok')
  })

  it('网络错误时返回 "unavailable"', async () => {
    stub.setLegal({ version: '2026-12-03', terms: '<p>Terms</p>', privacy: '<p>Privacy</p>' })
    stub.failAll('legalTerms', { network: true })
    const api = createAuthApi({ baseUrl: stub.baseUrl })
    const result = await probeLegalDocument(api, 'terms', { clientIp: null })
    expect(result).toBe('unavailable')
  })

  it('服务端 500 时返回 "unavailable"', async () => {
    stub.failAll('legalTerms', { status: 500, body: { statusCode: 500, message: 'Server Error' } })
    const api = createAuthApi({ baseUrl: stub.baseUrl })
    const result = await probeLegalDocument(api, 'terms', { clientIp: null })
    expect(result).toBe('unavailable')
  })

  it('延迟超时时返回 "unavailable"', async () => {
    stub.setLegal({ version: '2026-12-03', terms: '<p>Terms</p>', privacy: '<p>Privacy</p>' })
    stub.failAll('legalTerms', { delayMs: 300 })
    const api = createAuthApi({ baseUrl: stub.baseUrl, timeoutMs: 100 })
    const result = await probeLegalDocument(api, 'terms', { clientIp: null })
    expect(result).toBe('unavailable')
  })

  it('文档不存在（404）时返回 "unavailable"', async () => {
    // No legal set → stub returns 404 for legalTerms
    const api = createAuthApi({ baseUrl: stub.baseUrl })
    const result = await probeLegalDocument(api, 'terms', { clientIp: null })
    expect(result).toBe('unavailable')
  })
})
