// @vitest-environment node
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest'
import type { CookieJar } from '@/lib/session/cookies'
import type { AuthApi } from '@/lib/auth-api'
import type { Logger } from '@/lib/logging/logger'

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

vi.mock('@/lib/logging/logger', () => ({
  createLogger: vi.fn(() => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  })),
}))

import { redirect } from 'next/navigation'
import { rejectIfCrossSite, getNextCookieJar, getCallContext } from '@/lib/session/next'
import { getAuthApi, createAuthApi, UNAVAILABLE_MESSAGE } from '@/lib/auth-api'
import { createLogger } from '@/lib/logging/logger'
import { startAuthStub } from '@/testing/auth-stub/server'
import type { AuthStub } from '@/testing/auth-stub/server'
import { ACCESS_COOKIE, REFRESH_COOKIE } from '@/lib/session/cookies'

let registerAction: (typeof import('./register'))['registerAction']

// ── Shared state ───────────────────────────────────────────────────────────

let stub: AuthStub
let api: AuthApi

function createTestJar(): CookieJar & { names: string[]; store: Record<string, string> } {
  const store: Record<string, string> = {}
  const names: string[] = []
  return {
    names,
    store,
    get: (name: string) => store[name],
    set: (name: string, value: string) => {
      store[name] = value
      names.push(name)
    },
    delete: (name: string) => {
      delete store[name]
    },
  }
}

const env = process.env as Record<string, string | undefined>
const TEST_SERVICE_KEY = 'test-service-key-for-e2e-tests-only-aaaa'

beforeAll(async () => {
  env['AUTH_API_BASE_URL'] = 'http://127.0.0.1:0/api'
  env['SITE_ORIGIN'] = 'http://localhost:3100'
  env['TRUSTED_PROXY_HOPS'] = '1'

  stub = await startAuthStub()
  api = createAuthApi({ baseUrl: stub.baseUrl, serviceKey: TEST_SERVICE_KEY })
  vi.mocked(getAuthApi).mockReturnValue(api)

  registerAction = (await import('./register')).registerAction
})

afterAll(async () => {
  await stub.close()
})

beforeEach(() => {
  stub.reset()
  vi.mocked(redirect).mockReset()
  vi.mocked(rejectIfCrossSite).mockResolvedValue({ ok: true })
  vi.mocked(getCallContext).mockResolvedValue({ clientIp: '203.0.113.7' })

  // Reset createLogger mock to return fresh spy per test
  vi.mocked(createLogger).mockReturnValue({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  })
})

const VALID_INPUT = {
  email: 'alice@example.com',
  code: '123456',
  nickname: '小艾',
  password: 'Abc12345!',
  agreed: true,
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe('邮箱验证码注册并自动登录 / 注册成功并自动登录', () => {
  it('两个 Cookie 写入、redirect("/")，操作顺序是 legalVersion、register、agree', async () => {
    stub.setLegal({ version: '2026-12-03', terms: 'Terms', privacy: 'Privacy' })
    stub.issueCode('alice@example.com', '123456')

    const jar = createTestJar()
    vi.mocked(getNextCookieJar).mockResolvedValue(jar)

    await registerAction(VALID_INPUT)

    expect(jar.names).toContain(ACCESS_COOKIE)
    expect(jar.names).toContain(REFRESH_COOKIE)
    expect(vi.mocked(redirect)).toHaveBeenCalledWith('/')

    const ops = stub.requests.map((r) => r.op)
    expect(ops.indexOf('legalVersion')).toBeLessThan(ops.indexOf('register'))
    expect(ops.indexOf('register')).toBeLessThan(ops.indexOf('agree'))
  })
})

describe('登录后的去向 / 注册请求里的 next 不是文字', () => {
  it('next 为数字 123 → 仍注册成功并 redirect("/")', async () => {
    stub.setLegal({ version: '2026-12-03', terms: 'Terms', privacy: 'Privacy' })
    stub.issueCode('alice@example.com', '123456')

    const jar = createTestJar()
    vi.mocked(getNextCookieJar).mockResolvedValue(jar)

    await registerAction({ ...VALID_INPUT, next: 123 as unknown as string })

    expect(vi.mocked(redirect)).toHaveBeenCalledWith('/')
  })
})

describe('注册须同意协议 / 注册成功后记录协议版本', () => {
  it('agree 请求的 body 是 {version:"2026-12-03"}、Authorization 带新的访问令牌，且没有 x-service-key；register 请求带 x-service-key 与 x-trusted-client-ip', async () => {
    stub.setLegal({ version: '2026-12-03', terms: 'Terms', privacy: 'Privacy' })
    stub.issueCode('alice@example.com', '123456')

    const jar = createTestJar()
    vi.mocked(getNextCookieJar).mockResolvedValue(jar)

    await registerAction(VALID_INPUT)

    const agreeReq = stub.requests.find((r) => r.op === 'agree')
    expect(agreeReq).toBeDefined()
    const agreeBody = agreeReq!.body as Record<string, unknown>
    expect(agreeBody['version']).toBe('2026-12-03')

    // Authorization header on agree should be Bearer + access token stored in cookie
    const accessToken = jar.store[ACCESS_COOKIE]
    expect(agreeReq!.headers['authorization']).toBe(`Bearer ${accessToken}`)

    // agree must NOT have x-service-key
    expect(agreeReq!.headers['x-service-key']).toBeUndefined()

    // register MUST have x-service-key and x-trusted-client-ip
    const registerReq = stub.requests.find((r) => r.op === 'register')
    expect(registerReq).toBeDefined()
    expect(registerReq!.headers['x-service-key']).toBe(TEST_SERVICE_KEY)
    expect(registerReq!.headers['x-trusted-client-ip']).toBe('203.0.113.7')
  })
})

describe('注册须同意协议 / 记录失败不影响注册', () => {
  it('failNext("agree") 后仍写 Cookie 并 redirect，日志里没有令牌', async () => {
    stub.setLegal({ version: '2026-12-03', terms: 'Terms', privacy: 'Privacy' })
    stub.issueCode('alice@example.com', '123456')
    stub.failNext('agree', { status: 400, body: { statusCode: 400, message: 'Invalid version' } })

    const jar = createTestJar()
    vi.mocked(getNextCookieJar).mockResolvedValue(jar)

    const mockLogger: Logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
    vi.mocked(createLogger).mockReturnValue(mockLogger)

    await registerAction(VALID_INPUT)

    // Still writes cookies
    expect(jar.names).toContain(ACCESS_COOKIE)
    expect(jar.names).toContain(REFRESH_COOKIE)

    // Still redirects
    expect(vi.mocked(redirect)).toHaveBeenCalledWith('/')

    // Logger was called (consent failed)
    expect(mockLogger.error).toHaveBeenCalled()

    // Log calls must not contain the access token
    const accessToken = jar.store[ACCESS_COOKIE]
    for (const call of (mockLogger.error as ReturnType<typeof vi.fn>).mock.calls) {
      expect(JSON.stringify(call)).not.toContain(accessToken)
    }
  })
})

describe('legalVersion 失败时跳过记录、仍注册成功', () => {
  it('legalVersion 500 → 仍写 Cookie 并 redirect，agree 未被调用', async () => {
    stub.failNext('legalVersion', { status: 500 })
    stub.issueCode('alice@example.com', '123456')

    const jar = createTestJar()
    vi.mocked(getNextCookieJar).mockResolvedValue(jar)

    await registerAction(VALID_INPUT)

    expect(jar.names).toContain(ACCESS_COOKIE)
    expect(vi.mocked(redirect)).toHaveBeenCalledWith('/')

    const agreeReq = stub.requests.find((r) => r.op === 'agree')
    expect(agreeReq).toBeUndefined()
  })
})

describe('邮箱验证码注册并自动登录 / 验证码错误时不创建账号', () => {
  it('替身 400 → 失败 message「验证码错误或已过期」、不写 Cookie', async () => {
    stub.setLegal({ version: '2026-12-03', terms: 'Terms', privacy: 'Privacy' })
    // No issueCode — code will be wrong

    const jar = createTestJar()
    vi.mocked(getNextCookieJar).mockResolvedValue(jar)

    const result = await registerAction(VALID_INPUT)

    expect(result.ok).toBe(false)
    expect(result.message).toBe('验证码错误或已过期')
    expect(jar.names).toHaveLength(0)
    expect(vi.mocked(redirect)).not.toHaveBeenCalled()
  })
})

describe('认证服务异常时的表现 / 注册时认证服务返回服务端错误', () => {
  it('替身 500 → UNAVAILABLE_MESSAGE', async () => {
    stub.setLegal({ version: '2026-12-03', terms: 'Terms', privacy: 'Privacy' })
    stub.issueCode('alice@example.com', '123456')
    stub.failNext('register', { status: 500 })

    const jar = createTestJar()
    vi.mocked(getNextCookieJar).mockResolvedValue(jar)

    const result = await registerAction(VALID_INPUT)

    expect(result.ok).toBe(false)
    expect(result.message).toBe(UNAVAILABLE_MESSAGE)
    expect(jar.names).toHaveLength(0)
  })
})

describe('注册须同意协议 / 未勾选时提交注册', () => {
  it('不发任何替身请求', async () => {
    const jar = createTestJar()
    vi.mocked(getNextCookieJar).mockResolvedValue(jar)

    const result = await registerAction({ ...VALID_INPUT, agreed: false })

    expect(result.ok).toBe(false)
    expect(result.field).toBe('agreed')
    expect(stub.requests).toHaveLength(0)
  })
})

describe('邮箱验证码注册并自动登录 / 昵称首尾空白被去掉', () => {
  it('入参昵称有首尾空白，替身收到的 nickname 为去掉空白后的值', async () => {
    stub.setLegal({ version: '2026-12-03', terms: 'Terms', privacy: 'Privacy' })
    stub.issueCode('alice@example.com', '123456')

    const jar = createTestJar()
    vi.mocked(getNextCookieJar).mockResolvedValue(jar)

    await registerAction({ ...VALID_INPUT, nickname: '  小艾  ' })

    const req = stub.requests.find((r) => r.op === 'register')
    expect(req?.body as Record<string, unknown>).toMatchObject({ nickname: '小艾' })
  })

  it('昵称末尾 U+2028 被视为空白去掉，替身收到的 nickname 为 "小艾"', async () => {
    stub.setLegal({ version: '2026-12-03', terms: 'Terms', privacy: 'Privacy' })
    stub.issueCode('alice@example.com', '123456')

    const jar = createTestJar()
    vi.mocked(getNextCookieJar).mockResolvedValue(jar)

    await registerAction({ ...VALID_INPUT, nickname: '小艾' + String.fromCodePoint(0x2028) })

    const req = stub.requests.find((r) => r.op === 'register')
    expect(req?.body as Record<string, unknown>).toMatchObject({ nickname: '小艾' })
  })
})

describe('注册输入校验 / 昵称内部空格保留', () => {
  it('昵称 "小 艾" 请求体 nickname 为 "小 艾"', async () => {
    stub.setLegal({ version: '2026-12-03', terms: 'Terms', privacy: 'Privacy' })
    stub.issueCode('alice@example.com', '123456')

    const jar = createTestJar()
    vi.mocked(getNextCookieJar).mockResolvedValue(jar)

    await registerAction({ ...VALID_INPUT, nickname: '小 艾' })

    const req = stub.requests.find((r) => r.op === 'register')
    expect(req?.body as Record<string, unknown>).toMatchObject({ nickname: '小 艾' })
  })
})

describe('注册输入校验 / 昵称为空', () => {
  it('昵称全空白 → { ok: false, field: nickname, message: 请输入昵称 }，stub 无请求', async () => {
    const result = await registerAction({ ...VALID_INPUT, nickname: '  ' })
    expect(result).toEqual({ ok: false, field: 'nickname', message: '请输入昵称' })
    expect(stub.requests).toHaveLength(0)
  })
})

describe('注册输入校验 / 请求里缺昵称或昵称不是字符串（访客用的是发布前打开的旧注册页）', () => {
  type RegisterInput = Parameters<typeof registerAction>[0]

  it('请求没有 nickname → 不抛异常，{ ok: false, field: nickname, message: 请输入昵称 }，无替身请求', async () => {
    const result = await registerAction({
      ...VALID_INPUT,
      nickname: undefined,
    } as unknown as RegisterInput)
    expect(result).toEqual({ ok: false, field: 'nickname', message: '请输入昵称' })
    expect(stub.requests).toHaveLength(0)
  })

  it('nickname 不是字符串（数字 123）→ 同样当空值处理', async () => {
    const result = await registerAction({
      ...VALID_INPUT,
      nickname: 123,
    } as unknown as RegisterInput)
    expect(result).toEqual({ ok: false, field: 'nickname', message: '请输入昵称' })
    expect(stub.requests).toHaveLength(0)
  })

  it('请求没有 email → 不抛异常，{ ok: false, field: email, message: 请输入正确的邮箱地址 }，无替身请求', async () => {
    const result = await registerAction({
      ...VALID_INPUT,
      email: undefined,
    } as unknown as RegisterInput)
    expect(result).toEqual({ ok: false, field: 'email', message: '请输入正确的邮箱地址' })
    expect(stub.requests).toHaveLength(0)
  })

  it('请求没有 code → 不抛异常，{ ok: false, field: code, message: 请输入邮箱收到的 6 位验证码 }，无替身请求', async () => {
    const result = await registerAction({
      ...VALID_INPUT,
      code: undefined,
    } as unknown as RegisterInput)
    expect(result).toEqual({
      ok: false,
      field: 'code',
      message: '请输入邮箱收到的 6 位验证码',
    })
    expect(stub.requests).toHaveLength(0)
  })

  it('请求没有 password → 不抛异常，{ ok: false, field: password, message: 密码至少需要 8 位 }，无替身请求', async () => {
    const result = await registerAction({
      ...VALID_INPUT,
      password: undefined,
    } as unknown as RegisterInput)
    expect(result).toEqual({ ok: false, field: 'password', message: '密码至少需要 8 位' })
    expect(stub.requests).toHaveLength(0)
  })
})

describe('验证码前后的空白被去掉 / 注册页的验证码前后空白被去掉', () => {
  it('registerAction 收到验证码 " 123456 " 时，替身收到的注册请求里 code 为 "123456"', async () => {
    stub.setLegal({ version: '2026-12-03', terms: 'Terms', privacy: 'Privacy' })
    stub.issueCode('alice@example.com', '123456')

    const jar = createTestJar()
    vi.mocked(getNextCookieJar).mockResolvedValue(jar)

    await registerAction({ ...VALID_INPUT, code: ' 123456 ' })

    const req = stub.requests.find((r) => r.op === 'register')
    expect(req).toBeDefined()
    expect((req!.body as Record<string, unknown>)['code']).toBe('123456')
  })

  it('只有空白的验证码不合格', async () => {
    const result = await registerAction({ ...VALID_INPUT, code: '      ' })
    expect(result).toEqual({ ok: false, field: 'code', message: '请输入邮箱收到的 6 位验证码' })
    expect(stub.requests).toHaveLength(0)
  })
})

describe('注册输入校验 / 昵称含换行类字符', () => {
  it('昵称含 \\n → field: nickname，消息为「昵称不能包含换行」，无替身请求', async () => {
    const result = await registerAction({ ...VALID_INPUT, nickname: '小\n艾' })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.field).toBe('nickname')
      expect(result.message).toBe('昵称不能包含换行')
    }
    expect(stub.requests).toHaveLength(0)
  })
})

describe('注册输入校验 / 昵称先于密码检查', () => {
  it('昵称为空、密码 abc → field: nickname', async () => {
    const result = await registerAction({ ...VALID_INPUT, nickname: '', password: 'abc' })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.field).toBe('nickname')
    }
  })
})

describe('认证服务拒绝昵称时就地提示', () => {
  it('register 400 body.message 数组含昵称拒绝文案 → field:nickname, 页面文案, 不写 Cookie', async () => {
    stub.setLegal({ version: '2026-12-03', terms: 'Terms', privacy: 'Privacy' })
    stub.failNext('register', {
      status: 400,
      body: {
        statusCode: 400,
        message: ['名字需要 1 到 20 个字符，不能包含换行'],
        error: 'Bad Request',
      },
    })

    const jar = createTestJar()
    vi.mocked(getNextCookieJar).mockResolvedValue(jar)

    const result = await registerAction(VALID_INPUT)

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.field).toBe('nickname')
      expect(result.message).toBe('昵称需要 1 到 20 个字符，不能包含换行')
      expect(result.message).not.toContain('名字')
    }
    expect(jar.names).toHaveLength(0)
    expect(vi.mocked(redirect)).not.toHaveBeenCalled()
  })

  it('register 400 验证码错误（字符串 message）→ field 为 undefined', async () => {
    stub.setLegal({ version: '2026-12-03', terms: 'Terms', privacy: 'Privacy' })
    stub.failNext('register', {
      status: 400,
      body: { statusCode: 400, message: '验证码错误或已过期', error: 'Bad Request' },
    })

    const jar = createTestJar()
    vi.mocked(getNextCookieJar).mockResolvedValue(jar)

    const result = await registerAction(VALID_INPUT)

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.field).toBeUndefined()
      expect(result.message).toBe('验证码错误或已过期')
    }
  })
})
