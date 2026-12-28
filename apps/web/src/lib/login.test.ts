import { afterEach, describe, expect, it, vi } from 'vitest'
import { loginUrl, renewSession } from './login'

const AUTH = 'https://curryxu.com'

function stubFetch(answer: () => Promise<Response>) {
  const fetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(answer)
  vi.stubGlobal('fetch', fetch)
  return fetch
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('需要登录时给登录链接', () => {
  const here = 'https://blog.curryxu.com/write/edit?id=x'

  it('链接带编码后的当前网址', () => {
    expect(loginUrl(AUTH, here)).toBe(`${AUTH}/login?next=${encodeURIComponent(here)}`)
  })

  it('未过两步验证时给链接_带 mfa=1', () => {
    expect(loginUrl(AUTH, here, true)).toBe(`${AUTH}/login?mfa=1&next=${encodeURIComponent(here)}`)
  })
})

describe('写作页面静默续期', () => {
  it('续期请求只带凭证,没有请求体与请求头,有超时', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout')
    const fetch = stubFetch(async () => new Response('{}', { status: 200 }))

    await expect(renewSession(AUTH)).resolves.toBe('renewed')

    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, init] = fetch.mock.calls[0]!
    expect(url).toBe(`${AUTH}/api/auth/refresh`)
    expect(Object.keys(init).sort()).toEqual(['credentials', 'method', 'signal'])
    expect(init.method).toBe('POST')
    expect(init.credentials).toBe('include')
    expect(timeout).toHaveBeenCalledWith(10000)
  })

  it('同时的两次续期只发一个请求,结束后的下一次重新请求', async () => {
    const fetch = stubFetch(async () => new Response('{}', { status: 200 }))

    await Promise.all([renewSession(AUTH), renewSession(AUTH)])
    expect(fetch).toHaveBeenCalledTimes(1)

    await renewSession(AUTH)
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('续期返回 401 是需要登录', async () => {
    stubFetch(async () => new Response('{}', { status: 401 }))

    await expect(renewSession(AUTH)).resolves.toBe('login_required')
  })

  it.each([
    ['503', async () => new Response('{}', { status: 503 })],
    ['超时', async () => Promise.reject(new DOMException('timed out', 'TimeoutError'))],
    ['网络失败', async () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('身份无法确认时可重试_续期%s', async (_, answer) => {
    stubFetch(answer)

    await expect(renewSession(AUTH)).resolves.toBe('unavailable')
  })
})
