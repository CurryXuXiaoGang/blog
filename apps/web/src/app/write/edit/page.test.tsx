import { render } from '@testing-library/react'
import { cookies, headers } from 'next/headers'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LanguageProvider } from '@/lib/i18n/LanguageProvider'
import EditPage, { dynamic, generateMetadata, viewport } from './page'

vi.mock('next/headers', () => ({ cookies: vi.fn(), headers: vi.fn() }))
vi.mock('next/navigation', () => ({ usePathname: () => '/write/edit' }))

function givenRequest(acceptLanguage: string) {
  vi.mocked(cookies).mockResolvedValue({ get: () => undefined } as never)
  vi.mocked(headers).mockResolvedValue(new Headers({ 'accept-language': acceptLanguage }) as never)
}

/** The page is the tab title and the feature; the address goes to the feature. */
const authUrlOf = () => EditPage().props.children[1].props.authUrl as string

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('写作页面的登录服务地址可配置', () => {
  it('写作页面的登录服务地址可配置 / 编辑页：默认地址与按请求时的配置', () => {
    vi.stubEnv('AUTH_SERVICE_URL', undefined)
    expect(authUrlOf()).toBe('https://curryxu.com')
    vi.stubEnv('AUTH_SERVICE_URL', 'http://localhost:5174')
    expect(authUrlOf()).toBe('http://localhost:5174')
    expect(dynamic).toBe('force-dynamic')
  })
})

describe('写作页面外壳与收录', () => {
  it('写作页面外壳与收录 / 编辑页声明不被搜索引擎收录', async () => {
    givenRequest('zh-CN')

    expect((await generateMetadata()).robots).toEqual({ index: false, follow: false })
  })

  it.each([
    ['zh-CN', '编辑文章'],
    ['en', 'Edit post'],
  ])('写作页面的界面语言 / Accept-Language: %s 时标题是 %s', async (sent, title) => {
    givenRequest(sent)

    expect((await generateMetadata()).title).toBe(title)
  })

  it('写作页面的界面语言 / 标签标题跟着页面正在用的语言', () => {
    vi.stubGlobal('Request', class {})
    vi.stubGlobal('fetch', async () => new Response(null, { status: 401 }))
    document.title = '编辑文章'
    render(
      <LanguageProvider initialLang="en">
        <EditPage />
      </LanguageProvider>,
    )

    expect(document.title).toBe('Edit post')
  })
})

describe('手机上的操作条', () => {
  it('手机上的操作条 / 键盘弹出时页面跟着变矮', () => {
    expect(viewport).toEqual({ interactiveWidget: 'resizes-content' })
  })
})
