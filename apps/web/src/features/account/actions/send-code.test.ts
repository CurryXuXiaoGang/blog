// @vitest-environment node
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest'
import type { AuthApi } from '@/lib/auth-api'

// ── Mock setup ─────────────────────────────────────────────────────────────

vi.mock('next/navigation', () => ({
  redirect: vi.fn(),
}))

vi.mock('@/lib/session/next', () => ({
  rejectIfCrossSite: vi.fn(),
  getNextCookieJar: vi.fn(),
  getCallContext: vi.fn(),
}))

vi.mock('@/lib/auth-api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/auth-api')>('@/lib/auth-api')
  return { ...actual, getAuthApi: vi.fn() }
})

import { rejectIfCrossSite, getCallContext } from '@/lib/session/next'
import { getAuthApi, createAuthApi } from '@/lib/auth-api'
import { startAuthStub } from '@/testing/auth-stub/server'
import type { AuthStub } from '@/testing/auth-stub/server'

let sendCodeAction: (typeof import('./send-code'))['sendCodeAction']

// ── Shared state ───────────────────────────────────────────────────────────

let stub: AuthStub
let api: AuthApi

const env = process.env as Record<string, string | undefined>
const TEST_SERVICE_KEY = 'test-service-key-for-e2e-tests-only-aaaa'

beforeAll(async () => {
  env['AUTH_API_BASE_URL'] = 'http://127.0.0.1:0/api'
  env['SITE_ORIGIN'] = 'http://localhost:3100'
  env['TRUSTED_PROXY_HOPS'] = '1'

  stub = await startAuthStub()
  api = createAuthApi({ baseUrl: stub.baseUrl, serviceKey: TEST_SERVICE_KEY })
  vi.mocked(getAuthApi).mockReturnValue(api)

  sendCodeAction = (await import('./send-code')).sendCodeAction
})

afterAll(async () => {
  await stub.close()
})

beforeEach(() => {
  stub.reset()
  vi.mocked(rejectIfCrossSite).mockResolvedValue({ ok: true })
  vi.mocked(getCallContext).mockResolvedValue({ clientIp: null })
})

// ── Tests ──────────────────────────────────────────────────────────────────

describe('发送注册验证码 / 发送成功后进入冷却', () => {
  it('返回 resendAfterSeconds 为 60，替身收到的请求体含 purpose: "register"', async () => {
    const result = await sendCodeAction({ email: 'alice@example.com', agreed: true })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.resendAfterSeconds).toBe(60)

    const req = stub.requests.find((r) => r.op === 'sendCode')
    expect(req).toBeDefined()
    const body = req!.body as Record<string, unknown>
    expect(body['purpose']).toBe('register')
  })
})

describe('发送注册验证码 / 邮箱已注册', () => {
  it('409 → field:"email"、suggestLogin:true', async () => {
    stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!' })

    const result = await sendCodeAction({ email: 'alice@example.com', agreed: true })

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.field).toBe('email')
    expect(result.message).toBe('该邮箱已注册')
    expect(result.suggestLogin).toBe(true)
  })
})

describe('发送注册验证码 / 请求过于频繁', () => {
  it('替身 429「发送太频繁，请 40 秒后再试」与 retryAfterSeconds:40 → 原样 message 与 40', async () => {
    stub.failNext('sendCode', {
      status: 429,
      body: {
        statusCode: 429,
        message: '发送太频繁，请 40 秒后再试',
        retryAfterSeconds: 40,
      },
    })

    const result = await sendCodeAction({ email: 'alice@example.com', agreed: true })

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.message).toBe('发送太频繁，请 40 秒后再试')
    expect(result.retryAfterSeconds).toBe(40)
  })
})

describe('发送注册验证码 / 每小时发送次数用尽', () => {
  it('替身 429「该邮箱发送验证码次数过多，请稍后再试」与 retryAfterSeconds:1800 → 原样 message 与 1800', async () => {
    stub.failNext('sendCode', {
      status: 429,
      body: {
        statusCode: 429,
        message: '该邮箱发送验证码次数过多，请稍后再试',
        retryAfterSeconds: 1800,
      },
    })

    const result = await sendCodeAction({ email: 'alice@example.com', agreed: true })

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.message).toBe('该邮箱发送验证码次数过多，请稍后再试')
    expect(result.retryAfterSeconds).toBe(1800)
  })
})

describe('发送注册验证码 / 邮件发送失败时可立即重试', () => {
  it('替身 503「邮件发送失败，请稍后重试」→ message 原样，不带 retryAfterSeconds', async () => {
    stub.failNext('sendCode', {
      status: 503,
      body: { statusCode: 503, message: '邮件发送失败，请稍后重试' },
    })

    const result = await sendCodeAction({ email: 'alice@example.com', agreed: true })

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.message).toBe('邮件发送失败，请稍后重试')
    expect(result.retryAfterSeconds).toBeUndefined()
  })
})

describe('注册须同意协议 / 未勾选时请求验证码', () => {
  it('agreed:false → 失败、stub.requests 为空', async () => {
    const result = await sendCodeAction({ email: 'alice@example.com', agreed: false })

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.field).toBe('agreed')
    expect(stub.requests).toHaveLength(0)
  })
})

describe('认证请求来源限流 / 发送验证码与注册同样带上', () => {
  it('请求头带合法访客地址时替身收到 x-service-key 与 x-trusted-client-ip', async () => {
    vi.mocked(getCallContext).mockResolvedValue({ clientIp: '203.0.113.7' })

    await sendCodeAction({ email: 'alice@example.com', agreed: true })

    const req = stub.requests.find((r) => r.op === 'sendCode')
    expect(req).toBeDefined()
    expect(req!.headers['x-service-key']).toBe(TEST_SERVICE_KEY)
    expect(req!.headers['x-trusted-client-ip']).toBe('203.0.113.7')
  })
})
