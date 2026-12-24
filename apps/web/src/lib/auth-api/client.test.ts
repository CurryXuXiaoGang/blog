// @vitest-environment node
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest'
import { createAuthApi, DEFAULT_TIMEOUT_MS } from './client'
import { startAuthStub } from '@/testing/auth-stub/server'
import type { AuthStub } from '@/testing/auth-stub/server'
import { resetPasswordSample } from './samples'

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

function makeApi(opts?: {
  serviceKey?: string | null
  timeoutMs?: number
  onContractMismatch?: (op: string) => void
}) {
  return createAuthApi({
    baseUrl: stub.baseUrl,
    serviceKey: opts?.serviceKey,
    timeoutMs: opts?.timeoutMs,
    onContractMismatch: opts?.onContractMismatch,
  })
}

describe('认证服务异常时的表现', () => {
  it('认证服务无响应时超时', async () => {
    // AbortSignal.timeout is NOT driven by vi fake timers in Node 26 (common-context note).
    // Use the "approach from finding 2": injected fetchImpl that honours the signal, with a
    // small custom timeout (100 ms) to verify the abort mechanism without a long real wait.
    // DEFAULT_TIMEOUT_MS = 15000 is verified by the constant test below.
    let abortFired = false
    const fetchImpl = (_url: URL | RequestInfo, init?: RequestInit): Promise<Response> => {
      return new Promise<Response>((_, reject) => {
        const signal = init?.signal
        if (signal) {
          signal.addEventListener('abort', () => {
            abortFired = true
            reject(signal.reason as Error)
          })
        }
        // Never resolves naturally; only aborts via the signal
      })
    }
    const api = createAuthApi({ baseUrl: 'http://127.0.0.1:0', fetchImpl, timeoutMs: 100 })
    const result = await api.login(
      { email: 'test@example.com', password: 'pass' },
      { clientIp: null },
    )
    expect(abortFired).toBe(true)
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.kind).toBe('unavailable')
    }
  })

  it('登录时认证服务不可达', async () => {
    const closedStub = await startAuthStub()
    await closedStub.close()
    const api = createAuthApi({ baseUrl: closedStub.baseUrl, timeoutMs: 2000 })
    const result = await api.login(
      { email: 'test@example.com', password: 'pass' },
      { clientIp: null },
    )
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.kind).toBe('unavailable')
    }
  })

  it('注册时认证服务返回服务端错误', async () => {
    stub.seedUser({ email: 'other@example.com', password: 'Password1!' })
    stub.failNext('register', { status: 500 })
    const api = makeApi()
    const result = await api.register(
      { email: 'newuser@example.com', code: '123456', password: 'Password1!', nickname: '小艾' },
      { clientIp: null },
    )
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.kind).toBe('unavailable')
    }
  })
})

describe('正常响应', () => {
  it('sendCode 200 返回 resendAfterSeconds', async () => {
    const api = makeApi()
    const result = await api.sendCode(
      { email: 'new@example.com', purpose: 'register' },
      { clientIp: null },
    )
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(typeof result.value.resendAfterSeconds).toBe('number')
    }
  })

  it('sendCode 请求体含 purpose: "register"', async () => {
    const api = makeApi()
    await api.sendCode({ email: 'new@example.com', purpose: 'register' }, { clientIp: null })
    const req = stub.requests.find((r) => r.op === 'sendCode')
    expect(req?.body).toMatchObject({ purpose: 'register' })
  })

  it('sendCode 409 已注册邮箱返回 business 错误', async () => {
    stub.seedUser({ email: 'existing@example.com', password: 'Password1!' })
    const api = makeApi()
    const result = await api.sendCode(
      { email: 'existing@example.com', purpose: 'register' },
      { clientIp: null },
    )
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.kind).toBe('business')
    }
  })

  it('register 400 验证错误返回 validation', async () => {
    // Inject a validation error (400 with array message)
    stub.failNext('register', {
      status: 400,
      body: { statusCode: 400, message: ['email must be an email'], error: 'Bad Request' },
    })
    const api = makeApi()
    const result = await api.register(
      { email: 'bad', code: '000000', password: 'Password1!', nickname: '小艾' },
      { clientIp: null },
    )
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.kind).toBe('validation')
    }
  })

  it('login 401 返回 business 错误', async () => {
    stub.seedUser({ email: 'user@example.com', password: 'Password1!' })
    const api = makeApi()
    const result = await api.login(
      { email: 'user@example.com', password: 'wrongpass' },
      { clientIp: null },
    )
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.kind).toBe('business')
    }
  })

  it('login 429 返回 rate_limited', async () => {
    stub.failNext('login', {
      status: 429,
      body: {
        statusCode: 429,
        message: '登录失败次数过多，账号已临时锁定，请 15 分钟后再试',
        retryAfterSeconds: 900,
      },
    })
    const api = makeApi()
    const result = await api.login(
      { email: 'user@example.com', password: 'pass' },
      { clientIp: null },
    )
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.kind).toBe('rate_limited')
    }
  })

  it('sendCode 503 邮件失败消息原样', async () => {
    stub.failNext('sendCode', { status: 503, body: { message: '邮件发送失败，请稍后重试' } })
    const api = makeApi()
    const result = await api.sendCode(
      { email: 'new@example.com', purpose: 'register' },
      { clientIp: null },
    )
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.message).toBe('邮件发送失败，请稍后重试')
    }
  })

  it('邮箱验证码注册并自动登录 / register 请求体含 nickname', async () => {
    stub.issueCode('newreg2@example.com', '111111')
    const api = makeApi()
    await api.register(
      { email: 'newreg2@example.com', code: '111111', password: 'Password1!', nickname: '小艾' },
      { clientIp: null },
    )
    const req = stub.requests.find((r) => r.op === 'register')
    expect(req?.body).toMatchObject({ nickname: '小艾' })
  })

  it('200 但响应体是 {} 时返回 unavailable 并调 onContractMismatch', async () => {
    const onContractMismatch = vi.fn()
    // Inject a 200 response with empty body for login
    stub.failNext('login', { status: 200, body: {} })
    const api = createAuthApi({
      baseUrl: stub.baseUrl,
      onContractMismatch,
    })
    const result = await api.login(
      { email: 'user@example.com', password: 'pass' },
      { clientIp: null },
    )
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.kind).toBe('unavailable')
    }
    expect(onContractMismatch).toHaveBeenCalledOnce()
    expect(onContractMismatch).toHaveBeenCalledWith('login')
  })
})

describe('认证请求来源限流 / 请求头', () => {
  const KEY = 'test-service-key'
  const VALID_IP = '203.0.113.7'
  const IPV6 = '2001:db8::1'

  it('转发访客自己的来源地址：配置密钥且 clientIp 合法时带两个头', async () => {
    const api = createAuthApi({ baseUrl: stub.baseUrl, serviceKey: KEY })
    await api.login({ email: 'u@example.com', password: 'x' }, { clientIp: VALID_IP })
    const req = stub.requests.at(-1)
    expect(req?.headers['x-service-key']).toBe(KEY)
    expect(req?.headers['x-trusted-client-ip']).toBe(VALID_IP)
  })

  it('register 带两个头', async () => {
    stub.seedUser({ email: 'x@x.com', password: 'Password1!' })
    stub.issueCode('newreg@example.com', '999999')
    const api = createAuthApi({ baseUrl: stub.baseUrl, serviceKey: KEY })
    await api.register(
      { email: 'newreg@example.com', code: '999999', password: 'Password1!', nickname: '小艾' },
      { clientIp: VALID_IP },
    )
    const req = stub.requests.find((r) => r.op === 'register')
    expect(req?.headers['x-service-key']).toBe(KEY)
    expect(req?.headers['x-trusted-client-ip']).toBe(VALID_IP)
  })

  it('sendCode 带两个头', async () => {
    const api = createAuthApi({ baseUrl: stub.baseUrl, serviceKey: KEY })
    await api.sendCode({ email: 'send@example.com', purpose: 'register' }, { clientIp: VALID_IP })
    const req = stub.requests.find((r) => r.op === 'sendCode')
    expect(req?.headers['x-service-key']).toBe(KEY)
    expect(req?.headers['x-trusted-client-ip']).toBe(VALID_IP)
  })

  it('取不到合法来源地址时只带服务密钥 / clientIp null', async () => {
    const api = createAuthApi({ baseUrl: stub.baseUrl, serviceKey: KEY })
    await api.login({ email: 'u@example.com', password: 'x' }, { clientIp: null })
    const req = stub.requests.at(-1)
    expect(req?.headers['x-service-key']).toBe(KEY)
    expect(req?.headers['x-trusted-client-ip']).toBeUndefined()
  })

  it('取不到合法来源地址时只带服务密钥 / clientIp "unknown"', async () => {
    const api = createAuthApi({ baseUrl: stub.baseUrl, serviceKey: KEY })
    await api.login({ email: 'u@example.com', password: 'x' }, { clientIp: 'unknown' })
    const req = stub.requests.at(-1)
    expect(req?.headers['x-service-key']).toBe(KEY)
    expect(req?.headers['x-trusted-client-ip']).toBeUndefined()
  })

  it('取不到合法来源地址时只带服务密钥 / clientIp 是列表', async () => {
    const api = createAuthApi({ baseUrl: stub.baseUrl, serviceKey: KEY })
    await api.login(
      { email: 'u@example.com', password: 'x' },
      { clientIp: '203.0.113.7, 10.0.0.1' },
    )
    const req = stub.requests.at(-1)
    expect(req?.headers['x-service-key']).toBe(KEY)
    expect(req?.headers['x-trusted-client-ip']).toBeUndefined()
  })

  it('没有配置服务密钥时两个头都没有', async () => {
    const api = createAuthApi({ baseUrl: stub.baseUrl, serviceKey: null })
    await api.login({ email: 'u@example.com', password: 'x' }, { clientIp: VALID_IP })
    const req = stub.requests.at(-1)
    expect(req?.headers['x-service-key']).toBeUndefined()
    expect(req?.headers['x-trusted-client-ip']).toBeUndefined()
  })

  it('续期与取当前用户不带服务密钥：refresh 不带两个头', async () => {
    const api = createAuthApi({ baseUrl: stub.baseUrl, serviceKey: KEY })
    const tokens = stub.mintTokens('u@example.com')
    await api.refresh({ refreshToken: tokens.refreshToken }, { clientIp: VALID_IP })
    const req = stub.requests.find((r) => r.op === 'refresh')
    expect(req?.headers['x-service-key']).toBeUndefined()
    expect(req?.headers['x-trusted-client-ip']).toBeUndefined()
  })

  it('续期与取当前用户不带服务密钥：me 不带两个头', async () => {
    stub.seedUser({ email: 'meuser@example.com', password: 'Password1!' })
    const tokens = stub.mintTokens('meuser@example.com')
    const api = createAuthApi({ baseUrl: stub.baseUrl, serviceKey: KEY })
    await api.me(tokens.accessToken, { clientIp: VALID_IP })
    const req = stub.requests.find((r) => r.op === 'me')
    expect(req?.headers['x-service-key']).toBeUndefined()
    expect(req?.headers['x-trusted-client-ip']).toBeUndefined()
  })

  it('me 带 Authorization: Bearer', async () => {
    stub.seedUser({ email: 'meuser2@example.com', password: 'Password1!' })
    const tokens = stub.mintTokens('meuser2@example.com')
    const api = createAuthApi({ baseUrl: stub.baseUrl, serviceKey: KEY })
    await api.me(tokens.accessToken, { clientIp: null })
    const req = stub.requests.find((r) => r.op === 'me')
    expect(req?.headers['authorization']).toBe(`Bearer ${tokens.accessToken}`)
  })

  it('agree 带 Authorization: Bearer，不带服务密钥', async () => {
    stub.seedUser({ email: 'agreeuser@example.com', password: 'Password1!' })
    stub.setLegal({ version: '2.0', terms: '<p>Terms</p>', privacy: '<p>Privacy</p>' })
    const tokens = stub.mintTokens('agreeuser@example.com')
    const api = createAuthApi({ baseUrl: stub.baseUrl, serviceKey: KEY })
    await api.agree({ version: '2.0' }, tokens.accessToken, { clientIp: VALID_IP })
    const req = stub.requests.find((r) => r.op === 'agree')
    expect(req?.headers['authorization']).toBe(`Bearer ${tokens.accessToken}`)
    expect(req?.headers['x-service-key']).toBeUndefined()
    expect(req?.headers['x-trusted-client-ip']).toBeUndefined()
  })

  it('legalVersion 不带两个头', async () => {
    const api = createAuthApi({ baseUrl: stub.baseUrl, serviceKey: KEY })
    await api.legalVersion({ clientIp: VALID_IP })
    const req = stub.requests.find((r) => r.op === 'legalVersion')
    expect(req?.headers['x-service-key']).toBeUndefined()
    expect(req?.headers['x-trusted-client-ip']).toBeUndefined()
  })

  it('legalDocument 不带两个头', async () => {
    stub.setLegal({ version: '1.0', terms: '<p>Terms</p>', privacy: '<p>Privacy</p>' })
    const api = createAuthApi({ baseUrl: stub.baseUrl, serviceKey: KEY })
    await api.legalDocument('terms', { clientIp: VALID_IP })
    const req = stub.requests.find((r) => r.op === 'legalTerms')
    expect(req?.headers['x-service-key']).toBeUndefined()
    expect(req?.headers['x-trusted-client-ip']).toBeUndefined()
  })

  it('IPv6 地址原样带上', async () => {
    const api = createAuthApi({ baseUrl: stub.baseUrl, serviceKey: KEY })
    await api.login({ email: 'u@example.com', password: 'x' }, { clientIp: IPV6 })
    const req = stub.requests.at(-1)
    expect(req?.headers['x-trusted-client-ip']).toBe(IPV6)
  })

  it('createAuthApi timeoutMs 默认为 15000', async () => {
    // Verify the exported constant and that the client passes a signal to fetchImpl
    expect(DEFAULT_TIMEOUT_MS).toBe(15000)

    // Use an object wrapper so TypeScript does not narrow the reference to null
    const capture = { signal: null as AbortSignal | null }
    const fetchImpl = (_url: URL | RequestInfo, init?: RequestInit): Promise<Response> => {
      capture.signal = init?.signal ?? null
      // Reject immediately so the test does not hang
      return Promise.reject(new TypeError('fetch failed'))
    }

    const api = createAuthApi({ baseUrl: 'http://127.0.0.1:0', fetchImpl })
    await api.login({ email: 'u@example.com', password: 'pass' }, { clientIp: null })

    expect(capture.signal).not.toBeNull()
    expect(capture.signal).toBeInstanceOf(AbortSignal)
    // Signal is fresh — not yet aborted (timeout has not elapsed)
    expect(capture.signal?.aborted).toBe(false)
  })
})

describe('发送重置密码验证码 / 请求体含用途', () => {
  it('purpose: "reset_password" 时请求体含 purpose: "reset_password"', async () => {
    let capturedBody: unknown
    const fetchImpl = (_url: URL | RequestInfo, init?: RequestInit): Promise<Response> => {
      capturedBody = JSON.parse(init?.body as string) as unknown
      return Promise.resolve(
        new Response(JSON.stringify({ resendAfterSeconds: 60 }), { status: 200 }),
      )
    }
    const api = createAuthApi({ baseUrl: 'http://127.0.0.1:0', fetchImpl })
    await api.sendCode({ email: 'a@b.co', purpose: 'reset_password' }, { clientIp: null })
    expect(capturedBody).toEqual({ email: 'a@b.co', purpose: 'reset_password' })
  })

  it('purpose: "register" 时请求体含 purpose: "register"', async () => {
    let capturedBody: unknown
    const fetchImpl = (_url: URL | RequestInfo, init?: RequestInit): Promise<Response> => {
      capturedBody = JSON.parse(init?.body as string) as unknown
      return Promise.resolve(
        new Response(JSON.stringify({ resendAfterSeconds: 60 }), { status: 200 }),
      )
    }
    const api = createAuthApi({ baseUrl: 'http://127.0.0.1:0', fetchImpl })
    await api.sendCode({ email: 'a@b.co', purpose: 'register' }, { clientIp: null })
    expect(capturedBody).toEqual({ email: 'a@b.co', purpose: 'register' })
  })
})

describe('认证请求来源限流 / 发送重置验证码与重置密码同样带上', () => {
  const KEY = 'k'
  const IP = '203.0.113.7'

  function makeCapture(
    opts: { serviceKey?: string | null } = {},
    successBody: unknown = { resendAfterSeconds: 60 },
  ) {
    const captured: Array<Record<string, string>> = []
    const fetchImpl = (_url: URL | RequestInfo, init?: RequestInit): Promise<Response> => {
      captured.push((init?.headers ?? {}) as Record<string, string>)
      return Promise.resolve(new Response(JSON.stringify(successBody), { status: 200 }))
    }
    const api = createAuthApi({ baseUrl: 'http://127.0.0.1:0', ...opts, fetchImpl })
    return { api, captured }
  }

  it('sendCode(register)+serviceKey+clientIp 带两个头', async () => {
    const { api, captured } = makeCapture({ serviceKey: KEY })
    await api.sendCode({ email: 'a@b.co', purpose: 'register' }, { clientIp: IP })
    expect(captured[0]?.['X-Service-Key']).toBe(KEY)
    expect(captured[0]?.['X-Trusted-Client-IP']).toBe(IP)
  })

  it('sendCode(reset_password)+serviceKey+clientIp 带两个头', async () => {
    const { api, captured } = makeCapture({ serviceKey: KEY })
    await api.sendCode({ email: 'a@b.co', purpose: 'reset_password' }, { clientIp: IP })
    expect(captured[0]?.['X-Service-Key']).toBe(KEY)
    expect(captured[0]?.['X-Trusted-Client-IP']).toBe(IP)
  })

  it('resetPassword+serviceKey+clientIp 带两个头', async () => {
    const { api, captured } = makeCapture({ serviceKey: KEY }, { success: true })
    await api.resetPassword(
      { email: 'a@b.co', code: '123456', newPassword: 'Abc12345' },
      { clientIp: IP },
    )
    expect(captured[0]?.['X-Service-Key']).toBe(KEY)
    expect(captured[0]?.['X-Trusted-Client-IP']).toBe(IP)
  })

  it('clientIp 为 null 时只带服务密钥', async () => {
    const { api, captured } = makeCapture({ serviceKey: KEY }, { success: true })
    await api.resetPassword(
      { email: 'a@b.co', code: '123456', newPassword: 'Abc12345' },
      { clientIp: null },
    )
    expect(captured[0]?.['X-Service-Key']).toBe(KEY)
    expect(captured[0]?.['X-Trusted-Client-IP']).toBeUndefined()
  })

  it('没有配置服务密钥时两个头都没有', async () => {
    const { api, captured } = makeCapture({ serviceKey: null }, { success: true })
    await api.resetPassword(
      { email: 'a@b.co', code: '123456', newPassword: 'Abc12345' },
      { clientIp: IP },
    )
    expect(captured[0]?.['X-Service-Key']).toBeUndefined()
    expect(captured[0]?.['X-Trusted-Client-IP']).toBeUndefined()
  })
})

describe('用验证码重置密码 / 提交的内容', () => {
  it('POST /auth/password/reset，newPassword 逐字传递', async () => {
    let capturedUrl: string | undefined
    let capturedBody: unknown
    const fetchImpl = (url: URL | RequestInfo, init?: RequestInit): Promise<Response> => {
      capturedUrl = url.toString()
      capturedBody = JSON.parse(init?.body as string) as unknown
      return Promise.resolve(new Response(JSON.stringify({ success: true }), { status: 200 }))
    }
    const api = createAuthApi({ baseUrl: 'http://127.0.0.1:0', fetchImpl })
    await api.resetPassword(
      { email: 'a@b.co', code: '123456', newPassword: ' Abc12345 ' },
      { clientIp: null },
    )
    expect(capturedUrl).toBe('http://127.0.0.1:0/auth/password/reset')
    expect(capturedBody).toEqual({ email: 'a@b.co', code: '123456', newPassword: ' Abc12345 ' })
  })

  it('200 + resetPasswordSample → { ok: true, value: { success: true } }', async () => {
    const fetchImpl = (): Promise<Response> =>
      Promise.resolve(new Response(JSON.stringify(resetPasswordSample), { status: 200 }))
    const api = createAuthApi({ baseUrl: 'http://127.0.0.1:0', fetchImpl })
    const result = await api.resetPassword(
      { email: 'a@b.co', code: '123456', newPassword: 'Abc12345' },
      { clientIp: null },
    )
    expect(result).toEqual({ ok: true, value: { success: true } })
  })

  it('200 {} → ok: false，onContractMismatch 以 "resetPassword" 被调用', async () => {
    const onContractMismatch = vi.fn()
    const fetchImpl = (): Promise<Response> =>
      Promise.resolve(new Response(JSON.stringify({}), { status: 200 }))
    const api = createAuthApi({ baseUrl: 'http://127.0.0.1:0', fetchImpl, onContractMismatch })
    const result = await api.resetPassword(
      { email: 'a@b.co', code: '123456', newPassword: 'Abc12345' },
      { clientIp: null },
    )
    expect(result.ok).toBe(false)
    expect(onContractMismatch).toHaveBeenCalledOnce()
    expect(onContractMismatch).toHaveBeenCalledWith('resetPassword')
  })

  it('400 验证码错误或已过期 → error.kind === "business"，message 逐字相同', async () => {
    const fetchImpl = (): Promise<Response> =>
      Promise.resolve(
        new Response(JSON.stringify({ statusCode: 400, message: '验证码错误或已过期' }), {
          status: 400,
        }),
      )
    const api = createAuthApi({ baseUrl: 'http://127.0.0.1:0', fetchImpl })
    const result = await api.resetPassword(
      { email: 'a@b.co', code: '123456', newPassword: 'Abc12345' },
      { clientIp: null },
    )
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.kind).toBe('business')
      expect(result.error.message).toBe('验证码错误或已过期')
    }
  })

  it('429 → rate_limited', async () => {
    const fetchImpl = (): Promise<Response> =>
      Promise.resolve(
        new Response(JSON.stringify({ statusCode: 429, message: '请求过于频繁' }), { status: 429 }),
      )
    const api = createAuthApi({ baseUrl: 'http://127.0.0.1:0', fetchImpl })
    const result = await api.resetPassword(
      { email: 'a@b.co', code: '123456', newPassword: 'Abc12345' },
      { clientIp: null },
    )
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.kind).toBe('rate_limited')
    }
  })

  it('500 → unavailable', async () => {
    const fetchImpl = (): Promise<Response> =>
      Promise.resolve(
        new Response(JSON.stringify({ statusCode: 500, message: 'Internal Server Error' }), {
          status: 500,
        }),
      )
    const api = createAuthApi({ baseUrl: 'http://127.0.0.1:0', fetchImpl })
    const result = await api.resetPassword(
      { email: 'a@b.co', code: '123456', newPassword: 'Abc12345' },
      { clientIp: null },
    )
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.kind).toBe('unavailable')
    }
  })
})

describe('deleteAccount', () => {
  it('注销请求不带服务密钥与来源地址', async () => {
    let capturedUrl: string | undefined
    let capturedInit: RequestInit | undefined

    const fetchImpl = (url: URL | RequestInfo, init?: RequestInit): Promise<Response> => {
      capturedUrl = url.toString()
      capturedInit = init
      return Promise.resolve(
        new Response(JSON.stringify({ success: true, message: '账号已注销' }), { status: 200 }),
      )
    }

    const api = createAuthApi({ baseUrl: stub.baseUrl, serviceKey: 'K', fetchImpl })
    await api.deleteAccount('tok', { clientIp: '203.0.113.7' })

    const headers = capturedInit?.headers as Record<string, string> | undefined
    expect(capturedUrl).toBe(`${stub.baseUrl}/users/me`)
    expect(capturedInit?.method).toBe('DELETE')
    expect(headers?.['Authorization']).toBe('Bearer tok')
    expect(headers?.['X-Service-Key']).toBeUndefined()
    expect(headers?.['X-Trusted-Client-IP']).toBeUndefined()
  })

  it('注销成功', async () => {
    const fetchImpl = (): Promise<Response> => {
      return Promise.resolve(
        new Response(JSON.stringify({ success: true, message: '账号已注销' }), { status: 200 }),
      )
    }
    const api = createAuthApi({ baseUrl: stub.baseUrl, fetchImpl })
    const result = await api.deleteAccount('tok', { clientIp: null })
    expect(result).toEqual({ ok: true, value: { success: true } })
  })

  it('响应 401 → unauthorized', async () => {
    const fetchImpl = (): Promise<Response> => {
      return Promise.resolve(
        new Response(JSON.stringify({ statusCode: 401, message: 'token 无效或已过期' }), {
          status: 401,
        }),
      )
    }
    const api = createAuthApi({ baseUrl: stub.baseUrl, fetchImpl })
    const result = await api.deleteAccount('tok', { clientIp: null })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.kind).toBe('unauthorized')
    }
  })

  it('响应 500 → unavailable', async () => {
    const fetchImpl = (): Promise<Response> => {
      return Promise.resolve(
        new Response(JSON.stringify({ statusCode: 500, message: 'Internal Server Error' }), {
          status: 500,
        }),
      )
    }
    const api = createAuthApi({ baseUrl: stub.baseUrl, fetchImpl })
    const result = await api.deleteAccount('tok', { clientIp: null })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.kind).toBe('unavailable')
    }
  })

  it('fetchImpl 抛错 → unavailable', async () => {
    const fetchImpl = (): Promise<Response> => {
      return Promise.reject(new TypeError('fetch failed'))
    }
    const api = createAuthApi({ baseUrl: stub.baseUrl, fetchImpl })
    const result = await api.deleteAccount('tok', { clientIp: null })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.kind).toBe('unavailable')
    }
  })

  it('响应格式不符', async () => {
    const onContractMismatch = vi.fn()
    const fetchImpl = (): Promise<Response> => {
      return Promise.resolve(new Response(JSON.stringify({}), { status: 200 }))
    }
    const api = createAuthApi({ baseUrl: stub.baseUrl, fetchImpl, onContractMismatch })
    const result = await api.deleteAccount('tok', { clientIp: null })
    expect(result.ok).toBe(false)
    expect(onContractMismatch).toHaveBeenCalledOnce()
    expect(onContractMismatch).toHaveBeenCalledWith('deleteAccount')
  })

  it('请求挂起时按超时收尾', async () => {
    const fetchImpl = (_url: URL | RequestInfo, init?: RequestInit): Promise<Response> => {
      return new Promise<Response>((_, reject) => {
        const signal = init?.signal
        if (signal) {
          signal.addEventListener('abort', () => {
            reject(signal.reason as Error)
          })
        }
        // Never resolves naturally; only aborts via the signal
      })
    }
    const api = createAuthApi({ baseUrl: stub.baseUrl, fetchImpl, timeoutMs: 50 })
    const result = await api.deleteAccount('tok', { clientIp: null })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.kind).toBe('unavailable')
    }
  })
})
