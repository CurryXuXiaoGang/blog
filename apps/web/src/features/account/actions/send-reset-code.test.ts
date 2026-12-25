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

let sendResetCodeAction: (typeof import('./send-reset-code'))['sendResetCodeAction']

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

  sendResetCodeAction = (await import('./send-reset-code')).sendResetCodeAction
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

describe('发送重置密码验证码 / 发送成功后进入冷却', () => {
  it('已注册邮箱返回 { ok: true, resendAfterSeconds: 60 }，替身收到的请求体为 { email, purpose: "reset_password" }', async () => {
    stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!' })

    const result = await sendResetCodeAction({ email: 'alice@example.com' })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.resendAfterSeconds).toBe(60)

    const req = stub.requests.find((r) => r.op === 'sendCode')
    expect(req).toBeDefined()
    const body = req!.body as Record<string, unknown>
    expect(body['email']).toBe('alice@example.com')
    expect(body['purpose']).toBe('reset_password')
  })

  it('邮箱前后空格被去掉，不转小写', async () => {
    stub.seedUser({ email: 'ALICE@example.com', password: 'Abc12345!' })

    const result = await sendResetCodeAction({ email: '  ALICE@example.com ' })

    expect(result.ok).toBe(true)

    const req = stub.requests.find((r) => r.op === 'sendCode')
    expect(req).toBeDefined()
    const body = req!.body as Record<string, unknown>
    expect(body['email']).toBe('ALICE@example.com')
  })
})

describe('发送重置密码验证码 / 邮箱格式错误', () => {
  it('alice@ → field:"email"、「请输入正确的邮箱地址」且替身未收到请求', async () => {
    const result = await sendResetCodeAction({ email: 'alice@' })

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.field).toBe('email')
    expect(result.message).toBe('请输入正确的邮箱地址')
    expect(stub.requests).toHaveLength(0)
  })
})

describe('跨站写请求被拒绝', () => {
  it('rejectIfCrossSite 返回失败时替身未收到请求', async () => {
    vi.mocked(rejectIfCrossSite).mockResolvedValue({ ok: false, message: 'cross-site' })

    const result = await sendResetCodeAction({ email: 'alice@example.com' })

    expect(result.ok).toBe(false)
    expect(stub.requests).toHaveLength(0)
  })
})

describe('发送重置密码验证码 / 请求过于频繁', () => {
  it('替身 429「发送太频繁，请 40 秒后再试」与 retryAfterSeconds:40 → 原样 message 与 40', async () => {
    stub.failNext('sendCode', {
      status: 429,
      body: {
        statusCode: 429,
        message: '发送太频繁，请 40 秒后再试',
        retryAfterSeconds: 40,
      },
    })

    const result = await sendResetCodeAction({ email: 'alice@example.com' })

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.message).toBe('发送太频繁，请 40 秒后再试')
    expect(result.retryAfterSeconds).toBe(40)
  })
})

describe('发送重置密码验证码 / 每小时发送次数用尽', () => {
  it('替身 429 retryAfterSeconds:1800 → 原样 message 与 1800', async () => {
    stub.failNext('sendCode', {
      status: 429,
      body: {
        statusCode: 429,
        message: '该邮箱发送验证码次数过多，请稍后再试',
        retryAfterSeconds: 1800,
      },
    })

    const result = await sendResetCodeAction({ email: 'alice@example.com' })

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.message).toBe('该邮箱发送验证码次数过多，请稍后再试')
    expect(result.retryAfterSeconds).toBe(1800)
  })
})

describe('发送重置密码验证码 / 邮件发送失败时可立即重试', () => {
  it('替身 503「邮件发送失败，请稍后重试」→ message 原样，不带 retryAfterSeconds', async () => {
    stub.failNext('sendCode', {
      status: 503,
      body: { statusCode: 503, message: '邮件发送失败，请稍后重试' },
    })

    const result = await sendResetCodeAction({ email: 'alice@example.com' })

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.message).toBe('邮件发送失败，请稍后重试')
    expect(result.retryAfterSeconds).toBeUndefined()
  })
})

describe('重置流程不泄露邮箱是否已注册 / 未注册邮箱发送验证码的表现与已注册邮箱相同', () => {
  it('未注册邮箱返回与已注册邮箱逐字相同的结果', async () => {
    stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!' })

    const registeredResult = await sendResetCodeAction({ email: 'alice@example.com' })

    stub.reset()
    vi.mocked(rejectIfCrossSite).mockResolvedValue({ ok: true })
    vi.mocked(getCallContext).mockResolvedValue({ clientIp: null })

    const unregisteredResult = await sendResetCodeAction({ email: 'nobody@example.com' })

    expect(JSON.stringify(registeredResult)).toBe(JSON.stringify(unregisteredResult))
  })
})

describe('凭据不外泄', () => {
  it('邮箱 321 个字符且替身返回 400 数组消息时，message 为「请检查输入内容是否完整、格式是否正确」', async () => {
    // A 321-char email that passes isValidEmail (a@b.c + padding)
    const longEmail = 'a'.repeat(315) + '@b.co'
    stub.failNext('sendCode', {
      status: 400,
      body: { statusCode: 400, message: ['email must be shorter than 320 characters'] },
    })

    const result = await sendResetCodeAction({ email: longEmail })

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.message).toBe('请检查输入内容是否完整、格式是否正确')
  })
})
