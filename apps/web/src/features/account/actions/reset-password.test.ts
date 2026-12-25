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

import { redirect } from 'next/navigation'
import { rejectIfCrossSite, getCallContext } from '@/lib/session/next'
import { getAuthApi, createAuthApi } from '@/lib/auth-api'
import { startAuthStub } from '@/testing/auth-stub/server'
import type { AuthStub } from '@/testing/auth-stub/server'

let resetPasswordAction: (typeof import('./reset-password'))['resetPasswordAction']

// ── Shared state ───────────────────────────────────────────────────────────

let stub: AuthStub
let api: AuthApi

const env = process.env as Record<string, string | undefined>
const TEST_SERVICE_KEY = 'test-service-key-for-e2e-tests-only-aaaa'

beforeAll(async () => {
  env['AUTH_API_BASE_URL'] = 'http://127.0.0.1:0/api'
  env['SITE_ORIGIN'] = 'http://localhost:3100'
  env['TRUSTED_PROXY_HOPS'] = '1'
  env['SERVICE_KEY'] = TEST_SERVICE_KEY

  stub = await startAuthStub()
  api = createAuthApi({ baseUrl: stub.baseUrl, serviceKey: TEST_SERVICE_KEY })
  vi.mocked(getAuthApi).mockReturnValue(api)

  resetPasswordAction = (await import('./reset-password')).resetPasswordAction
})

afterAll(async () => {
  await stub.close()
  delete env['SERVICE_KEY']
})

beforeEach(() => {
  stub.reset()
  vi.mocked(rejectIfCrossSite).mockResolvedValue({ ok: true })
  vi.mocked(getCallContext).mockResolvedValue({ clientIp: null })
  vi.mocked(redirect as unknown as () => void).mockClear()
})

// ── Tests ──────────────────────────────────────────────────────────────────

describe('用验证码重置密码 / 提交的内容', () => {
  it('邮箱 trim、验证码 normalize、新密码原样，redirect 以 /login?reset=1 调用', async () => {
    stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!' })
    stub.issueCode('alice@example.com', '123456', 'reset_password')

    await resetPasswordAction({
      email: '  alice@example.com  ',
      code: '123456',
      newPassword: 'Newpass123',
    })

    const req = stub.requests.find((r) => r.op === 'resetPassword')
    expect(req).toBeDefined()
    const body = req!.body as Record<string, unknown>
    expect(body['email']).toBe('alice@example.com')
    expect(body['code']).toBe('123456')
    expect(body['newPassword']).toBe('Newpass123')
    expect(vi.mocked(redirect)).toHaveBeenCalledWith('/login?reset=1')
  })
})

describe('用验证码重置密码 / 新密码首尾空格原样提交', () => {
  it('newPassword 前后空格不被 trim', async () => {
    stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!' })
    stub.issueCode('alice@example.com', '123456', 'reset_password')

    await resetPasswordAction({
      email: 'alice@example.com',
      code: '123456',
      newPassword: ' Abc12345 ',
    })

    const req = stub.requests.find((r) => r.op === 'resetPassword')
    expect(req).toBeDefined()
    const body = req!.body as Record<string, unknown>
    expect(body['newPassword']).toBe(' Abc12345 ')
  })
})

describe('重置密码输入校验 / 恰好 8 位的新密码可以提交', () => {
  it('8 位密码到达替身', async () => {
    stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!' })
    stub.issueCode('alice@example.com', '123456', 'reset_password')

    await resetPasswordAction({
      email: 'alice@example.com',
      code: '123456',
      newPassword: 'Abc12345',
    })

    const req = stub.requests.find((r) => r.op === 'resetPassword')
    expect(req).toBeDefined()
    const body = req!.body as Record<string, unknown>
    expect(body['newPassword']).toBe('Abc12345')
  })
})

describe('重置密码输入校验 / 恰好 64 位的新密码可以提交', () => {
  it('64 位密码到达替身', async () => {
    stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!' })
    stub.issueCode('alice@example.com', '123456', 'reset_password')
    // 64 chars with letter and digit
    const pw = 'Abc1' + 'x'.repeat(60)

    await resetPasswordAction({
      email: 'alice@example.com',
      code: '123456',
      newPassword: pw,
    })

    const req = stub.requests.find((r) => r.op === 'resetPassword')
    expect(req).toBeDefined()
    const body = req!.body as Record<string, unknown>
    expect(body['newPassword']).toBe(pw)
  })
})

describe('验证码前后的空白被去掉 / 重置页', () => {
  it('验证码「 123456 」去掉空白后到达替身', async () => {
    stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!' })
    stub.issueCode('alice@example.com', '123456', 'reset_password')

    await resetPasswordAction({
      email: 'alice@example.com',
      code: ' 123456 ',
      newPassword: 'Newpass123',
    })

    const req = stub.requests.find((r) => r.op === 'resetPassword')
    expect(req).toBeDefined()
    const body = req!.body as Record<string, unknown>
    expect(body['code']).toBe('123456')
  })

  it('验证码「　123456 」（全角空格）去掉空白后到达替身', async () => {
    stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!' })
    stub.issueCode('alice@example.com', '123456', 'reset_password')

    await resetPasswordAction({
      email: 'alice@example.com',
      code: '　123456 ',
      newPassword: 'Newpass123',
    })

    const req = stub.requests.find((r) => r.op === 'resetPassword')
    expect(req).toBeDefined()
    const body = req!.body as Record<string, unknown>
    expect(body['code']).toBe('123456')
  })

  it('验证码中间有空格「123 456」返回 field:code，替身未收到请求', async () => {
    const result = await resetPasswordAction({
      email: 'alice@example.com',
      code: '123 456',
      newPassword: 'Newpass123',
    })

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.field).toBe('code')
    expect(stub.requests).toHaveLength(0)
  })
})

describe('重置成功后回到登录页 / next 参数', () => {
  it('next: "/account" → redirect("/login?reset=1&next=%2Faccount")', async () => {
    stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!' })
    stub.issueCode('alice@example.com', '123456', 'reset_password')

    await resetPasswordAction({
      email: 'alice@example.com',
      code: '123456',
      newPassword: 'Newpass123',
      next: '/account',
    })

    expect(vi.mocked(redirect)).toHaveBeenCalledWith('/login?reset=1&next=%2Faccount')
  })

  it('next: "//evil.example" → redirect("/login?reset=1")', async () => {
    stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!' })
    stub.issueCode('alice@example.com', '123456', 'reset_password')

    await resetPasswordAction({
      email: 'alice@example.com',
      code: '123456',
      newPassword: 'Newpass123',
      next: '//evil.example',
    })

    expect(vi.mocked(redirect)).toHaveBeenCalledWith('/login?reset=1')
  })

  it('next: "https://evil.example/" → redirect("/login?reset=1")', async () => {
    stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!' })
    stub.issueCode('alice@example.com', '123456', 'reset_password')

    await resetPasswordAction({
      email: 'alice@example.com',
      code: '123456',
      newPassword: 'Newpass123',
      next: 'https://evil.example/',
    })

    expect(vi.mocked(redirect)).toHaveBeenCalledWith('/login?reset=1')
  })
})

describe('重置密码输入校验 / 服务端复核', () => {
  it('邮箱不合法 → { ok: false, field: "email" }，替身未收到请求', async () => {
    const result = await resetPasswordAction({
      email: 'alice@',
      code: '123456',
      newPassword: 'Newpass123',
    })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.field).toBe('email')
    expect(stub.requests).toHaveLength(0)
  })

  it('新密码过短 → { ok: false, field: "password" }，替身未收到请求', async () => {
    const result = await resetPasswordAction({
      email: 'alice@example.com',
      code: '123456',
      newPassword: 'abc123',
    })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.field).toBe('password')
    expect(stub.requests).toHaveLength(0)
  })

  it('验证码不是 6 位数字 → { ok: false, field: "code" }，替身未收到请求', async () => {
    const result = await resetPasswordAction({
      email: 'alice@example.com',
      code: '12345',
      newPassword: 'Newpass123',
    })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.field).toBe('code')
    expect(stub.requests).toHaveLength(0)
  })
})

describe('重置密码输入校验 / 请求里缺字段或字段不是字符串（伪造的 Server Action 请求）', () => {
  type ResetInput = Parameters<typeof resetPasswordAction>[0]
  const VALID: ResetInput = {
    email: 'alice@example.com',
    code: '123456',
    newPassword: 'Newpass123',
  }

  it('请求没有 code → 不抛异常，{ ok: false, field: code, message: 请输入邮箱收到的 6 位验证码 }，无替身请求', async () => {
    const result = await resetPasswordAction({ ...VALID, code: undefined } as unknown as ResetInput)
    expect(result).toEqual({
      ok: false,
      field: 'code',
      message: '请输入邮箱收到的 6 位验证码',
    })
    expect(stub.requests).toHaveLength(0)
  })

  it('code 不是字符串（数字 123456）→ 同样当空值处理', async () => {
    const result = await resetPasswordAction({ ...VALID, code: 123456 } as unknown as ResetInput)
    expect(result).toEqual({
      ok: false,
      field: 'code',
      message: '请输入邮箱收到的 6 位验证码',
    })
    expect(stub.requests).toHaveLength(0)
  })

  it('请求没有 newPassword → 不抛异常，{ ok: false, field: password, message: 密码至少需要 8 位 }，无替身请求', async () => {
    const result = await resetPasswordAction({
      ...VALID,
      newPassword: undefined,
    } as unknown as ResetInput)
    expect(result).toEqual({ ok: false, field: 'password', message: '密码至少需要 8 位' })
    expect(stub.requests).toHaveLength(0)
  })

  it('newPassword 不是字符串（数组）→ 同样当空值处理', async () => {
    const result = await resetPasswordAction({
      ...VALID,
      newPassword: ['Newpass123'],
    } as unknown as ResetInput)
    expect(result).toEqual({ ok: false, field: 'password', message: '密码至少需要 8 位' })
    expect(stub.requests).toHaveLength(0)
  })

  it('请求没有 email → 不抛异常，{ ok: false, field: email, message: 请输入正确的邮箱地址 }，无替身请求', async () => {
    const result = await resetPasswordAction({
      ...VALID,
      email: undefined,
    } as unknown as ResetInput)
    expect(result).toEqual({ ok: false, field: 'email', message: '请输入正确的邮箱地址' })
    expect(stub.requests).toHaveLength(0)
  })
})

describe('用验证码重置密码 / 验证码错误时不改变登录态', () => {
  it('替身返回 400「验证码错误或已过期」→ 返回失败，redirect 未调用', async () => {
    stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!' })
    // No issueCode → stub returns 400

    const result = await resetPasswordAction({
      email: 'alice@example.com',
      code: '000000',
      newPassword: 'Newpass123',
    })

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.message).toBe('验证码错误或已过期')
    expect(vi.mocked(redirect)).not.toHaveBeenCalled()
  })
})

describe('重置流程不泄露邮箱是否已注册 / 未注册邮箱重置失败的提示与验证码错误相同', () => {
  it('未注册邮箱返回与验证码错误逐字相同的「验证码错误或已过期」', async () => {
    // nobody@example.com not seeded → stub returns 400 with same message
    stub.failNext('resetPassword', {
      status: 400,
      body: { statusCode: 400, message: '验证码错误或已过期' },
    })

    const result = await resetPasswordAction({
      email: 'nobody@example.com',
      code: '123456',
      newPassword: 'Newpass123',
    })

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.message).toBe('验证码错误或已过期')
  })
})

describe('跨站写请求被拒绝 / 跨站重置密码请求', () => {
  it('rejectIfCrossSite 返回失败时替身未收到请求', async () => {
    vi.mocked(rejectIfCrossSite).mockResolvedValue({ ok: false, message: 'cross-site' })

    const result = await resetPasswordAction({
      email: 'alice@example.com',
      code: '123456',
      newPassword: 'Newpass123',
    })

    expect(result.ok).toBe(false)
    expect(stub.requests).toHaveLength(0)
  })
})

describe('凭据不外泄 / 重置密码的日志不含凭据', () => {
  it('action 运行期间 console 无凭据（可以完全不记录日志）', async () => {
    stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!' })
    stub.issueCode('alice@example.com', '123456', 'reset_password')

    const lines: string[] = []
    const capture = (...args: unknown[]) => lines.push(JSON.stringify(args))
    const spies = (['log', 'info', 'warn', 'error'] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation(capture),
    )

    try {
      await resetPasswordAction({
        email: 'alice@example.com',
        code: '123456',
        newPassword: 'N3w-pass1',
      })
    } finally {
      spies.forEach((s) => s.mockRestore())
    }

    const all = lines.join('\n')
    expect(all).not.toContain('N3w-pass1')
    expect(all).not.toContain('123456')
    expect(all).not.toContain(TEST_SERVICE_KEY)
  })
})
