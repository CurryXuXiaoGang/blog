// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { originGate } from './gate'

function makeReq(
  method: string,
  origin: string | null,
): { method: string; headers: { get(name: string): string | null } } {
  return {
    method,
    headers: { get: (name: string) => (name.toLowerCase() === 'origin' ? origin : null) },
  }
}

describe('跨站写请求被拒绝 / originGate', () => {
  it('POST + 跨站 Origin → 返回状态码 403 的 Response', () => {
    const result = originGate(makeReq('POST', 'https://evil.example'), 'https://my-blog.example')
    expect(result).not.toBeNull()
    expect(result?.status).toBe(403)
  })

  it('POST + 同源 → null', () => {
    const result = originGate(makeReq('POST', 'https://my-blog.example'), 'https://my-blog.example')
    expect(result).toBeNull()
  })

  it('GET + 跨站 Origin → null（读请求放行）', () => {
    const result = originGate(makeReq('GET', 'https://evil.example'), 'https://my-blog.example')
    expect(result).toBeNull()
  })
})
