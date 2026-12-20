// @vitest-environment node
import { describe, it, expect, beforeEach, vi } from 'vitest'

// process.env is typed with read-only NODE_ENV in some TS versions; cast to allow mutation in tests
const env = process.env as Record<string, string | undefined>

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
