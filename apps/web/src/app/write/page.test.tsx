import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import WritePage, { dynamic, metadata } from './page'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('写作页面的登录服务地址可配置', () => {
  it('写作页面的登录服务地址可配置 / 默认地址：没有配置时用 https://curryxu.com', () => {
    vi.stubEnv('AUTH_SERVICE_URL', undefined)

    expect(WritePage().props.authUrl).toBe('https://curryxu.com')
  })

  it('写作页面的登录服务地址可配置 / 默认地址：没登录时「去登录」指向它', async () => {
    vi.stubEnv('AUTH_SERVICE_URL', undefined)
    // A browser resolves `/api/...` against the page; Node's Request does not.
    vi.stubGlobal('Request', class {})
    vi.stubGlobal('fetch', async () => new Response(null, { status: 401 }))

    render(<WritePage />)

    expect(await screen.findByRole('link', { name: '去登录' })).toHaveAttribute(
      'href',
      expect.stringMatching(/^https:\/\/curryxu\.com\//),
    )
  })

  it('写作页面的登录服务地址可配置 / 本机联调地址：按请求时的配置', () => {
    vi.stubEnv('AUTH_SERVICE_URL', 'http://localhost:5174')

    expect(WritePage().props.authUrl).toBe('http://localhost:5174')
    // Rendered for each request: a static page would keep the value of the build.
    expect(dynamic).toBe('force-dynamic')
  })
})

describe('写作页面外壳与收录', () => {
  it('写作页面外壳与收录 / 声明不被搜索引擎收录', () => {
    expect(metadata.robots).toEqual({ index: false, follow: false })
  })

  it('写作页面外壳与收录 / 写作的标签页标题是固定的「写作」', () => {
    expect(metadata.title).toBe('写作')
  })
})
