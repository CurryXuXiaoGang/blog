import { render, screen } from '@testing-library/react'
import { cookies, headers } from 'next/headers'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LanguageProvider } from '@/lib/i18n/LanguageProvider'
import WritePage, { dynamic, generateMetadata } from './page'

vi.mock('next/headers', () => ({ cookies: vi.fn(), headers: vi.fn() }))
vi.mock('next/navigation', () => ({ usePathname: () => '/write' }))

function givenRequest(acceptLanguage: string) {
  vi.mocked(cookies).mockResolvedValue({ get: () => undefined } as never)
  vi.mocked(headers).mockResolvedValue(new Headers({ 'accept-language': acceptLanguage }) as never)
}

/** The page is the tab title and the feature; the address goes to the feature. */
const authUrlOf = () => WritePage().props.children[1].props.authUrl as string

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('写作页面的登录服务地址可配置', () => {
  it('写作页面的登录服务地址可配置 / 默认地址：没有配置时用 https://curryxu.com', () => {
    vi.stubEnv('AUTH_SERVICE_URL', undefined)

    expect(authUrlOf()).toBe('https://curryxu.com')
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

    expect(authUrlOf()).toBe('http://localhost:5174')
    // Rendered for each request: a static page would keep the value of the build.
    expect(dynamic).toBe('force-dynamic')
  })
})

describe('写作页面外壳与收录', () => {
  it('写作页面外壳与收录 / 声明不被搜索引擎收录', async () => {
    givenRequest('zh-CN')

    expect((await generateMetadata()).robots).toEqual({ index: false, follow: false })
  })

  it.each([
    ['zh-CN', '写作'],
    ['en', 'Write'],
  ])('写作页面的界面语言 / Accept-Language: %s 时标题是 %s', async (sent, title) => {
    givenRequest(sent)

    expect((await generateMetadata()).title).toBe(title)
  })

  it('写作页面的界面语言 / 标签标题跟着页面正在用的语言', () => {
    vi.stubGlobal('Request', class {})
    vi.stubGlobal('fetch', async () => new Response(null, { status: 401 }))
    document.title = '写作'
    render(
      <LanguageProvider initialLang="en">
        <WritePage />
      </LanguageProvider>,
    )

    expect(document.title).toBe('Write')
  })
})
