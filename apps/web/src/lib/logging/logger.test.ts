// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { createLogger } from './logger'

describe('凭据不外泄 / 日志不含凭据', () => {
  it('含凭据的 fields 在日志输出中全部被脱敏，secrets 里的值也被替换', () => {
    const lines: string[] = []
    const logger = createLogger({
      sink: (line) => lines.push(line),
      secrets: ['e2e-service-key-0123456789abcdef'],
    })

    // Log with many sensitive field names
    logger.info('auth-event', {
      password: 'S3cret-pass1',
      code: '123456',
      accessToken: 'eyJhbGciOiJub25lIn0.eyJzdWIiOiIxIn0.stub',
      email: 'alice@example.com',
      note: 'login as alice@example.com',
      serviceKey: 'k',
      clientIp: '203.0.113.7',
    })

    // Log with a value containing the secret string
    logger.warn('service-call', {
      message: 'call with e2e-service-key-0123456789abcdef',
    })

    const all = lines.join('\n')

    // Sensitive values must not appear in any line
    expect(all).not.toContain('S3cret-pass1')
    expect(all).not.toContain('123456')
    expect(all).not.toContain('eyJhbGciOiJub25lIn0.eyJzdWIiOiIxIn0.stub')
    expect(all).not.toContain('alice@example.com')
    expect(all).not.toContain('203.0.113.7')
    expect(all).not.toContain('e2e-service-key-0123456789abcdef')
  })

  it('每行能 JSON.parse，含 level、time、event', () => {
    const lines: string[] = []
    const logger = createLogger({ sink: (line) => lines.push(line) })

    logger.info('test-event', { x: 1 })
    logger.warn('another-event')
    logger.error('error-event', { msg: 'boom' })

    expect(lines).toHaveLength(3)
    for (const line of lines) {
      const parsed = JSON.parse(line) as Record<string, unknown>
      expect(parsed).toHaveProperty('level')
      expect(parsed).toHaveProperty('time')
      expect(parsed).toHaveProperty('event')
    }
    expect((JSON.parse(lines[0]!) as Record<string, unknown>).level).toBe('info')
    expect((JSON.parse(lines[1]!) as Record<string, unknown>).level).toBe('warn')
    expect((JSON.parse(lines[2]!) as Record<string, unknown>).level).toBe('error')
  })

  it('fields 中的 level、time、event 键不能覆盖信封元数据', () => {
    // Callers must not be able to falsify the envelope by passing these names as fields
    const lines: string[] = []
    const logger = createLogger({ sink: (line) => lines.push(line) })

    logger.warn('real-event', {
      level: 'info',
      event: 'fake-event',
      time: '1970-01-01T00:00:00.000Z',
    })

    expect(lines).toHaveLength(1)
    const parsed = JSON.parse(lines[0]!) as Record<string, unknown>
    expect(parsed.level).toBe('warn')
    expect(parsed.event).toBe('real-event')
    expect(parsed.time).not.toBe('1970-01-01T00:00:00.000Z')
  })
})
