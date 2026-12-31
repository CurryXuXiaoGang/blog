import { render } from '@testing-library/react'
import { cookies, headers } from 'next/headers'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LanguageProvider } from '@/lib/i18n/LanguageProvider'
import ProfilePage, { generateMetadata } from './page'

vi.mock('next/headers', () => ({ cookies: vi.fn(), headers: vi.fn() }))
vi.mock('next/navigation', () => ({ usePathname: () => '/write/profile' }))

function givenRequest(acceptLanguage: string) {
  vi.mocked(cookies).mockResolvedValue({ get: () => undefined } as never)
  vi.mocked(headers).mockResolvedValue(new Headers({ 'accept-language': acceptLanguage }) as never)
}

afterEach(() => vi.unstubAllGlobals())

describe('写作页面外壳与收录', () => {
  it('写作页面外壳与收录 / 资料页声明不被搜索引擎收录', async () => {
    givenRequest('zh-CN')

    expect((await generateMetadata()).robots).toEqual({ index: false, follow: false })
  })

  it.each([
    ['zh-CN', '我的主页'],
    ['en', 'My page'],
  ])('写作页面的界面语言 / Accept-Language: %s 时标题是 %s', async (sent, title) => {
    givenRequest(sent)

    expect((await generateMetadata()).title).toBe(title)
  })

  it('写作页面的界面语言 / 标签标题跟着页面正在用的语言', () => {
    vi.stubGlobal('Request', class {})
    vi.stubGlobal('fetch', async () => new Response(null, { status: 401 }))
    document.title = '我的主页'
    render(
      <LanguageProvider initialLang="en">
        <ProfilePage />
      </LanguageProvider>,
    )

    expect(document.title).toBe('My page')
  })
})
