// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { resolveClientIp } from './client-ip'

describe('认证请求来源限流 / 访客自带的转发头不被采信', () => {
  it('跳数 1：取倒数第 1 项（代理追加的真实地址），忽略访客自带的第 1 项', () => {
    // Visitor supplied 198.51.100.9; trusted proxy appended 203.0.113.7
    expect(resolveClientIp('198.51.100.9, 203.0.113.7', 1)).toBe('203.0.113.7')
  })

  it('链中所有项均非合法 IP 地址时返回 null', () => {
    expect(resolveClientIp('a, b, c', 1)).toBeNull()
  })

  it('跳数 2：取倒数第 2 项', () => {
    // Last item (10.0.0.1) is an internal proxy hop; second-from-right is the real client
    expect(resolveClientIp('198.51.100.9, 203.0.113.7, 10.0.0.1', 2)).toBe('203.0.113.7')
  })

  it('单个值、跳数 1 → 该值', () => {
    expect(resolveClientIp('203.0.113.7', 1)).toBe('203.0.113.7')
  })

  it('IPv6 地址原样返回', () => {
    expect(resolveClientIp('2001:db8::1', 1)).toBe('2001:db8::1')
  })

  it('forwardedFor 为 null 时返回 null', () => {
    expect(resolveClientIp(null, 1)).toBeNull()
  })

  it('forwardedFor 为空串时返回 null', () => {
    expect(resolveClientIp('', 1)).toBeNull()
  })

  it('跳数大于项数时返回 null', () => {
    expect(resolveClientIp('203.0.113.7', 2)).toBeNull()
  })
})

describe('认证请求来源限流 / 取不到合法来源地址时只带服务密钥', () => {
  it('"unknown" 不是合法 IP，返回 null', () => {
    expect(resolveClientIp('unknown', 1)).toBeNull()
  })

  it('"203.0.113.7:443" 带端口，不是合法单 IP，返回 null', () => {
    expect(resolveClientIp('203.0.113.7:443', 1)).toBeNull()
  })

  it('跳数超过 XFF 链长度时返回 null', () => {
    // "203.0.113.7, 10.0.0.1" has 2 items; hops=3 exceeds count → null
    expect(resolveClientIp('203.0.113.7, 10.0.0.1', 3)).toBeNull()
  })
})
