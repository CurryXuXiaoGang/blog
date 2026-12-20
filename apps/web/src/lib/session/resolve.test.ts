// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { createAuthApi } from '@/lib/auth-api'
import { startAuthStub, type AuthStub } from '@/testing/auth-stub/server'
import { getSessionUser } from './resolve'
import { createRecordingJar, ACCESS_COOKIE } from './cookies'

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

function makeApi() {
  return createAuthApi({ baseUrl: stub.baseUrl })
}

describe('getSessionUser', () => {
  it('已登录 → authenticated，user.nickname 为「alice」', async () => {
    stub.seedUser({ email: 'alice@example.com', password: 'Password1!', nickname: 'alice' })
    const tokens = stub.mintTokens('alice@example.com')
    const { jar } = createRecordingJar(`${ACCESS_COOKIE}=${tokens.accessToken}`)

    const result = await getSessionUser({
      api: makeApi(),
      jar,
      ctx: { clientIp: null },
    })

    expect(result.status).toBe('authenticated')
    if (result.status === 'authenticated') {
      expect(result.user.nickname).toBe('alice')
    }
  })

  it('revokeAll() 后 → anonymous', async () => {
    stub.seedUser({ email: 'revoked@example.com', password: 'Password1!', nickname: 'alice' })
    const tokens = stub.mintTokens('revoked@example.com')
    stub.revokeAll()
    const { jar } = createRecordingJar(`${ACCESS_COOKIE}=${tokens.accessToken}`)

    const result = await getSessionUser({
      api: makeApi(),
      jar,
      ctx: { clientIp: null },
    })

    expect(result.status).toBe('anonymous')
  })

  it('failAll("me", {network:true}) → unavailable', async () => {
    stub.seedUser({ email: 'netfail@example.com', password: 'Password1!', nickname: 'alice' })
    const tokens = stub.mintTokens('netfail@example.com')
    stub.failAll('me', { network: true })
    const { jar } = createRecordingJar(`${ACCESS_COOKIE}=${tokens.accessToken}`)

    const result = await getSessionUser({
      api: makeApi(),
      jar,
      ctx: { clientIp: null },
    })

    expect(result.status).toBe('unavailable')
  })

  it('没有 Cookie → anonymous 且 stub.requests 为空', async () => {
    const { jar } = createRecordingJar('')

    const result = await getSessionUser({
      api: makeApi(),
      jar,
      ctx: { clientIp: null },
    })

    expect(result.status).toBe('anonymous')
    expect(stub.requests).toHaveLength(0)
  })

  it('Cookie 值是 "garbage" → anonymous，不抛异常', async () => {
    const { jar } = createRecordingJar(`${ACCESS_COOKIE}=garbage`)

    // Should not throw even though the token is invalid
    const result = await getSessionUser({
      api: makeApi(),
      jar,
      ctx: { clientIp: null },
    })

    expect(result.status).toBe('anonymous')
  })
})
