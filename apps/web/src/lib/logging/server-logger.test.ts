// @vitest-environment node
import { describe, it, expect, beforeEach, vi } from 'vitest'

const env = process.env as Record<string, string | undefined>

describe('凭据不外泄 / 日志器工厂用服务密钥脱敏 (S3)', () => {
  beforeEach(() => {
    vi.resetModules()
  })

  it('S3: 配置了密钥时，日志器对包含密钥值的消息字段进行脱敏', async () => {
    env['AUTH_API_SERVICE_KEY'] = 'super-secret-key-s3-test-abc'
    const lines: string[] = []
    const { getServerLogger } = await import('./server-logger')
    const logger = getServerLogger({ sink: (line) => lines.push(line) })
    logger.warn('service-call', { note: 'called with super-secret-key-s3-test-abc' })
    expect(lines.length).toBe(1)
    expect(lines[0]).not.toContain('super-secret-key-s3-test-abc')
    expect(lines[0]).toContain('[REDACTED]')
    delete env['AUTH_API_SERVICE_KEY']
  })

  it('S3: 没有密钥时日志器正常工作（无崩溃、格式正确）', async () => {
    delete env['AUTH_API_SERVICE_KEY']
    const lines: string[] = []
    const { getServerLogger } = await import('./server-logger')
    const logger = getServerLogger({ sink: (line) => lines.push(line) })
    logger.info('test-event', { note: 'no key configured' })
    expect(lines.length).toBe(1)
    const parsed = JSON.parse(lines[0]!) as Record<string, unknown>
    expect(parsed.level).toBe('info')
    expect(parsed.event).toBe('test-event')
  })

  it('S3: 注入的 sink 能捕获日志输出', async () => {
    const lines: string[] = []
    const { getServerLogger } = await import('./server-logger')
    const logger = getServerLogger({ sink: (line) => lines.push(line) })
    logger.warn('capture-test')
    // Sink must receive the output, not stdout
    expect(lines.length).toBeGreaterThan(0)
  })
})
