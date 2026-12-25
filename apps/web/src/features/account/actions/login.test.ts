// @vitest-environment node
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest'
import type { CookieJar } from '@/lib/session/cookies'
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

// Mock only getAuthApi so we can inject a stub-connected API
vi.mock('@/lib/auth-api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/auth-api')>('@/lib/auth-api')
  return { ...actual, getAuthApi: vi.fn() }
})

import { redirect } from 'next/navigation'
import { rejectIfCrossSite, getNextCookieJar, getCallContext } from '@/lib/session/next'
import { getAuthApi, createAuthApi, UNAVAILABLE_MESSAGE, THROTTLED_MESSAGE } from '@/lib/auth-api'
import { startAuthStub } from '@/testing/auth-stub/server'
import type { AuthStub } from '@/testing/auth-stub/server'
import { ACCESS_COOKIE, REFRESH_COOKIE } from '@/lib/session/cookies'

// Loaded after mocks so it picks them up
let loginAction: (typeof import('./login'))['loginAction']

// ── Shared state ───────────────────────────────────────────────────────────

let stub: AuthStub
let api: AuthApi

// Cookie jar helper - tracks set calls
function createTestJar(): CookieJar & { names: string[] } {
  const store: Record<string, string> = {}
  const names: string[] = []
  return {
    names,
    get: (name: string) => store[name],
    // CookieJar.set signature has 3 params but we only need the first two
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
  env['AUTH_API_BASE_URL'] = 'http://127.0.0.1:0/api' // placeholder
  env['SITE_ORIGIN'] = 'http://localhost:3100'
  env['TRUSTED_PROXY_HOPS'] = '1'

  stub = await startAuthStub()
  api = createAuthApi({ baseUrl: stub.baseUrl, serviceKey: TEST_SERVICE_KEY })
  vi.mocked(getAuthApi).mockReturnValue(api)

  // Import loginAction after mocks are set up
  loginAction = (await import('./login')).loginAction
})

afterAll(async () => {
  await stub.close()
})

beforeEach(() => {
  stub.reset()
  vi.mocked(redirect).mockReset()
  vi.mocked(rejectIfCrossSite).mockResolvedValue({ ok: true })
  vi.mocked(getCallContext).mockResolvedValue({ clientIp: null })
})

// ── Helpers ────────────────────────────────────────────────────────────────

function makeFormData(fields: Record<string, string>): FormData {
  const fd = new FormData()
  for (const [k, v] of Object.entries(fields)) {
    fd.set(k, v)
  }
  return fd
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe('邮箱密码登录 / 登录成功', () => {
  it('写入两个 Cookie 且 redirect 以 "/" 调用', async () => {
    stub.seedUser({ email: 'alice@example.com', password: 'abc12345' })

    const jar = createTestJar()
    vi.mocked(getNextCookieJar).mockResolvedValue(jar)

    const fd = makeFormData({ email: 'alice@example.com', password: 'abc12345' })
    await loginAction(null, fd)

    expect(jar.names).toContain(ACCESS_COOKIE)
    expect(jar.names).toContain(REFRESH_COOKIE)
    expect(vi.mocked(redirect)).toHaveBeenCalledWith('/')
  })
})

describe('邮箱大小写与空格不影响登录', () => {
  it('提交 "  ALICE@Example.com " 时替身收到的邮箱是 "ALICE@Example.com"（trim，不 toLowerCase）', async () => {
    // The stub normalises to lowercase for lookup, so the user is found
    stub.seedUser({ email: 'alice@example.com', password: 'abc12345' })

    const jar = createTestJar()
    vi.mocked(getNextCookieJar).mockResolvedValue(jar)

    const fd = makeFormData({ email: '  ALICE@Example.com ', password: 'abc12345' })
    await loginAction(null, fd)

    // Stub received trimmed email (only trim, not toLowerCase)
    const loginReq = stub.requests.find((r) => r.op === 'login')
    expect(loginReq).toBeDefined()
    const body = loginReq!.body as Record<string, unknown>
    expect(body['email']).toBe('ALICE@Example.com')

    // Login succeeded
    expect(jar.names).toContain(ACCESS_COOKIE)
    expect(vi.mocked(redirect)).toHaveBeenCalledWith('/')
  })
})

describe('登录失败的提示', () => {
  it('密码错误时返回「邮箱或密码错误」', async () => {
    stub.seedUser({ email: 'alice@example.com', password: 'abc12345' })

    const jar = createTestJar()
    vi.mocked(getNextCookieJar).mockResolvedValue(jar)

    const fd = makeFormData({ email: 'alice@example.com', password: 'wrong12345' })
    const result = await loginAction(null, fd)

    expect(result?.ok).toBe(false)
    expect(result?.message).toBe('邮箱或密码错误')
    expect(jar.names).toHaveLength(0)
    expect(vi.mocked(redirect)).not.toHaveBeenCalled()
  })

  it('邮箱未注册时与密码错误返回完全相同的提示（邮箱未注册）', async () => {
    // nobody@example.com is not seeded
    const jar = createTestJar()
    vi.mocked(getNextCookieJar).mockResolvedValue(jar)

    const fd = makeFormData({ email: 'nobody@example.com', password: 'abc12345' })
    const result = await loginAction(null, fd)

    expect(result?.message).toBe('邮箱或密码错误')
  })

  it('账号被临时锁定（429 带 retryAfterSeconds）时 message 原样返回', async () => {
    stub.failNext('login', {
      status: 429,
      body: {
        statusCode: 429,
        message: '登录失败次数过多，账号已临时锁定，请 15 分钟后再试',
        retryAfterSeconds: 900,
      },
    })

    const jar = createTestJar()
    vi.mocked(getNextCookieJar).mockResolvedValue(jar)

    const fd = makeFormData({ email: 'alice@example.com', password: 'abc12345' })
    const result = await loginAction(null, fd)

    expect(result?.ok).toBe(false)
    expect(result?.message).toBe('登录失败次数过多，账号已临时锁定，请 15 分钟后再试')
    expect(result?.retryAfterSeconds).toBe(900)
  })
})

describe('认证请求来源限流 / 超出限额时的提示', () => {
  it('替身返回 429 ThrottlerException 时显示「操作太频繁，请稍后再试」', async () => {
    stub.failNext('login', {
      status: 429,
      body: { statusCode: 429, message: 'ThrottlerException: Too Many Requests' },
    })

    const jar = createTestJar()
    vi.mocked(getNextCookieJar).mockResolvedValue(jar)

    const fd = makeFormData({ email: 'alice@example.com', password: 'abc12345' })
    const result = await loginAction(null, fd)

    expect(result?.ok).toBe(false)
    expect(result?.message).toBe(THROTTLED_MESSAGE)
  })
})

describe('认证服务异常时的表现 / 登录时认证服务不可达', () => {
  it('网络故障时返回「服务暂时不可用，请稍后重试」', async () => {
    stub.failNext('login', { network: true })

    const jar = createTestJar()
    vi.mocked(getNextCookieJar).mockResolvedValue(jar)

    const fd = makeFormData({ email: 'alice@example.com', password: 'abc12345' })
    const result = await loginAction(null, fd)

    expect(result?.ok).toBe(false)
    expect(result?.message).toBe(UNAVAILABLE_MESSAGE)
    expect(jar.names).toHaveLength(0)
  })
})

describe('认证请求来源限流 / 转发访客自己的来源地址', () => {
  it('配置了服务密钥时，替身收到的 x-trusted-client-ip 与 x-service-key 正确', async () => {
    stub.seedUser({ email: 'alice@example.com', password: 'abc12345' })

    const jar = createTestJar()
    vi.mocked(getNextCookieJar).mockResolvedValue(jar)
    // getCallContext mock returns the resolved IP (after resolveClientIp applied hops)
    vi.mocked(getCallContext).mockResolvedValue({ clientIp: '203.0.113.7' })

    const fd = makeFormData({ email: 'alice@example.com', password: 'abc12345' })
    await loginAction(null, fd)

    const loginReq = stub.requests.find((r) => r.op === 'login')
    expect(loginReq).toBeDefined()
    expect(loginReq!.headers['x-trusted-client-ip']).toBe('203.0.113.7')
    expect(loginReq!.headers['x-service-key']).toBe(TEST_SERVICE_KEY)
  })
})

describe('登录后的去向', () => {
  it('next 为站外地址时 redirect 以 "/" 调用', async () => {
    stub.seedUser({ email: 'alice@example.com', password: 'abc12345' })

    const jar = createTestJar()
    vi.mocked(getNextCookieJar).mockResolvedValue(jar)

    const fd = makeFormData({
      email: 'alice@example.com',
      password: 'abc12345',
      next: 'https://evil.example/',
    })
    await loginAction(null, fd)

    expect(vi.mocked(redirect)).toHaveBeenCalledWith('/')
  })
})

describe('跨站写请求被拒绝', () => {
  it('Origin 不匹配时不发任何替身请求、不写 Cookie', async () => {
    vi.mocked(rejectIfCrossSite).mockResolvedValue({
      ok: false,
      message: '请求来源不被允许，请刷新页面后重试',
    })

    const jar = createTestJar()
    vi.mocked(getNextCookieJar).mockResolvedValue(jar)

    const fd = makeFormData({ email: 'alice@example.com', password: 'abc12345' })
    const result = await loginAction(null, fd)

    expect(result?.ok).toBe(false)
    expect(stub.requests).toHaveLength(0)
    expect(jar.names).toHaveLength(0)
  })
})

describe('[Review Focus 1] 密码中的特殊字符', () => {
  it('密码 "  p@ss&w%rd 1 " 原样到达替身，不被 trim 或编码', async () => {
    // The stub accepts any password matching its user, so seed with same password
    const rawPassword = '  p@ss&w%rd 1 '
    stub.seedUser({ email: 'alice@example.com', password: rawPassword })

    const jar = createTestJar()
    vi.mocked(getNextCookieJar).mockResolvedValue(jar)

    const fd = makeFormData({ email: 'alice@example.com', password: rawPassword })
    await loginAction(null, fd)

    const loginReq = stub.requests.find((r) => r.op === 'login')
    expect(loginReq).toBeDefined()
    const body = loginReq!.body as Record<string, unknown>
    expect(body['password']).toBe(rawPassword)
  })
})
