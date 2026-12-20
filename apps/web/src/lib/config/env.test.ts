// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { getServerConfig } from './env'

describe('getServerConfig', () => {
  it('缺少 AUTH_API_BASE_URL 时抛出错误', () => {
    expect(() => getServerConfig({})).toThrow('AUTH_API_BASE_URL 未配置')
  })

  it('末尾斜杠被去掉', () => {
    const cfg = getServerConfig({ AUTH_API_BASE_URL: 'https://example.com/api/' })
    expect(cfg.authApiBaseUrl).toBe('https://example.com/api')
  })

  it('AUTH_API_SERVICE_KEY 缺省得 null', () => {
    const cfg = getServerConfig({ AUTH_API_BASE_URL: 'https://example.com/api' })
    expect(cfg.authApiServiceKey).toBeNull()
  })

  it('AUTH_API_SERVICE_KEY 空串得 null', () => {
    const cfg = getServerConfig({
      AUTH_API_BASE_URL: 'https://example.com/api',
      AUTH_API_SERVICE_KEY: '',
    })
    expect(cfg.authApiServiceKey).toBeNull()
  })

  it('AUTH_API_SERVICE_KEY 空白得 null', () => {
    const cfg = getServerConfig({
      AUTH_API_BASE_URL: 'https://example.com/api',
      AUTH_API_SERVICE_KEY: '   ',
    })
    expect(cfg.authApiServiceKey).toBeNull()
  })

  it('AUTH_API_SERVICE_KEY 有值得到去空白后的值', () => {
    const cfg = getServerConfig({
      AUTH_API_BASE_URL: 'https://example.com/api',
      AUTH_API_SERVICE_KEY: '  my-key  ',
    })
    expect(cfg.authApiServiceKey).toBe('my-key')
  })

  it('只设 NEXT_PUBLIC_AUTH_API_SERVICE_KEY 时仍得 null', () => {
    const cfg = getServerConfig({
      AUTH_API_BASE_URL: 'https://example.com/api',
      NEXT_PUBLIC_AUTH_API_SERVICE_KEY: 'leaked',
    })
    expect(cfg.authApiServiceKey).toBeNull()
  })

  it('TRUSTED_PROXY_HOPS 为 abc 时得 1', () => {
    const cfg = getServerConfig({
      AUTH_API_BASE_URL: 'https://example.com/api',
      TRUSTED_PROXY_HOPS: 'abc',
    })
    expect(cfg.trustedProxyHops).toBe(1)
  })

  it('TRUSTED_PROXY_HOPS 为 0 时得 1', () => {
    const cfg = getServerConfig({
      AUTH_API_BASE_URL: 'https://example.com/api',
      TRUSTED_PROXY_HOPS: '0',
    })
    expect(cfg.trustedProxyHops).toBe(1)
  })

  it('TRUSTED_PROXY_HOPS 缺省时得 1', () => {
    const cfg = getServerConfig({ AUTH_API_BASE_URL: 'https://example.com/api' })
    expect(cfg.trustedProxyHops).toBe(1)
  })

  it('TRUSTED_PROXY_HOPS 为 2 时得 2', () => {
    const cfg = getServerConfig({
      AUTH_API_BASE_URL: 'https://example.com/api',
      TRUSTED_PROXY_HOPS: '2',
    })
    expect(cfg.trustedProxyHops).toBe(2)
  })

  it('NODE_ENV=production 时 secureCookies 为 true', () => {
    const cfg = getServerConfig({
      AUTH_API_BASE_URL: 'https://example.com/api',
      NODE_ENV: 'production',
    })
    expect(cfg.secureCookies).toBe(true)
  })

  it('NODE_ENV 非 production 时 secureCookies 为 false', () => {
    const cfg = getServerConfig({
      AUTH_API_BASE_URL: 'https://example.com/api',
      NODE_ENV: 'development',
    })
    expect(cfg.secureCookies).toBe(false)
  })
})
