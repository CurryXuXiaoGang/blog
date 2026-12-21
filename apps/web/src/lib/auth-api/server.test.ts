// @vitest-environment node
import { describe, it, expect, beforeEach, beforeAll, afterAll, vi } from 'vitest'
import { startAuthStub } from '@/testing/auth-stub/server'
import type { AuthStub } from '@/testing/auth-stub/server'

// process.env is typed with read-only NODE_ENV in some TS versions; cast to allow mutation in tests
const env = process.env as Record<string, string | undefined>

// Stub shared by W2 tests only
let w2Stub: AuthStub

beforeAll(async () => {
  w2Stub = await startAuthStub()
})

afterAll(async () => {
  await w2Stub.close()
})

// Reset module cache between tests since getAuthApi caches internally
describe('getAuthApi / 凭据不外泄 / 生产环境缺密钥警告', () => {
  beforeEach(() => {
    vi.resetModules()
  })

  it('NODE_ENV=production 且没有密钥时记录一条警告日志（字段里不含值）', async () => {
    const writeSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    env['AUTH_API_BASE_URL'] = 'https://example.com/api'
    env['NODE_ENV'] = 'production'
    delete env['AUTH_API_SERVICE_KEY']
    const { getAuthApi } = await import('./server')
    getAuthApi()
    expect(writeSpy).toHaveBeenCalled()
    const output = (writeSpy.mock.calls as unknown[][])[0]?.[0] as string
    expect(output).not.toContain('AUTH_API_SERVICE_KEY')
    // Should not contain any value
    expect(output.toLowerCase()).toContain('warn')
    writeSpy.mockRestore()
  })

  it('有密钥时不记录警告', async () => {
    const writeSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    env['AUTH_API_BASE_URL'] = 'https://example.com/api'
    env['NODE_ENV'] = 'production'
    env['AUTH_API_SERVICE_KEY'] = 'some-key'
    const { getAuthApi } = await import('./server')
    getAuthApi()
    const calls = writeSpy.mock.calls as unknown[][]
    const hasWarn = calls.some(
      (c) => typeof c[0] === 'string' && (c[0] as string).toLowerCase().includes('warn'),
    )
    expect(hasWarn).toBe(false)
    writeSpy.mockRestore()
    delete env['AUTH_API_SERVICE_KEY']
  })

  it('非生产环境时不记录警告', async () => {
    const writeSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    env['AUTH_API_BASE_URL'] = 'https://example.com/api'
    env['NODE_ENV'] = 'development'
    delete env['AUTH_API_SERVICE_KEY']
    const { getAuthApi } = await import('./server')
    getAuthApi()
    const calls = writeSpy.mock.calls as unknown[][]
    const hasWarn = calls.some(
      (c) => typeof c[0] === 'string' && (c[0] as string).toLowerCase().includes('warn'),
    )
    expect(hasWarn).toBe(false)
    writeSpy.mockRestore()
  })

  it('重复调用只记一次警告', async () => {
    const writeSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    env['AUTH_API_BASE_URL'] = 'https://example.com/api'
    env['NODE_ENV'] = 'production'
    delete env['AUTH_API_SERVICE_KEY']
    const { getAuthApi } = await import('./server')
    getAuthApi()
    getAuthApi()
    getAuthApi()
    const warnCalls = (writeSpy.mock.calls as unknown[][]).filter(
      (c) => typeof c[0] === 'string' && (c[0] as string).toLowerCase().includes('warn'),
    )
    expect(warnCalls.length).toBe(1)
    writeSpy.mockRestore()
  })
})

describe('W2 / getAuthApi / 契约不符日志 / auth_api_contract_mismatch', () => {
  beforeEach(() => {
    vi.resetModules()
    w2Stub.reset()
  })

  it('W2: login 200 {} 返回 unavailable 且 logger 记录包含操作名的 auth_api_contract_mismatch', async () => {
    const lines: string[] = []
    env['AUTH_API_BASE_URL'] = w2Stub.baseUrl
    env['AUTH_API_SERVICE_KEY'] = 'w2-test-service-key-abcdef01234'
    env['NODE_ENV'] = 'test'

    w2Stub.failNext('login', { status: 200, body: { unexpected: 'payload' } })

    const { getAuthApi } = await import('./server')
    const api = getAuthApi({ testSink: (line) => lines.push(line) })

    const result = await api.login(
      { email: 'user@example.com', password: 'pass' },
      { clientIp: null },
    )

    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.kind).toBe('unavailable')

    const mismatchLines = lines.filter((l) => {
      try {
        return (JSON.parse(l) as Record<string, unknown>).event === 'auth_api_contract_mismatch'
      } catch {
        return false
      }
    })
    expect(mismatchLines.length).toBe(1)
    expect(mismatchLines[0]).toContain('login')
    delete env['AUTH_API_SERVICE_KEY']
  })

  it('W2: 契约不符日志不含响应体内容、不含密钥值', async () => {
    const lines: string[] = []
    const secretKey = 'w2-must-not-appear-in-logs-xyz99'
    env['AUTH_API_BASE_URL'] = w2Stub.baseUrl
    env['AUTH_API_SERVICE_KEY'] = secretKey
    env['NODE_ENV'] = 'test'

    w2Stub.failNext('login', { status: 200, body: { secretBodyField: 'body-secret-content' } })

    const { getAuthApi } = await import('./server')
    const api = getAuthApi({ testSink: (line) => lines.push(line) })

    await api.login({ email: 'user@example.com', password: 'pass' }, { clientIp: null })

    const allOutput = lines.join('\n')
    expect(allOutput).not.toContain('body-secret-content')
    expect(allOutput).not.toContain(secretKey)
    delete env['AUTH_API_SERVICE_KEY']
  })
})
