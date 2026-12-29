import React from 'react'
import { render } from '@testing-library/react'
import { cookies, headers } from 'next/headers'
import { beforeEach, describe, it, expect, vi } from 'vitest'
import SiteFooter from '@/components/SiteFooter'
import { LanguageProvider } from '@/lib/i18n/LanguageProvider'
import RootLayout from './layout'

vi.mock('next/headers', () => ({ cookies: vi.fn(), headers: vi.fn() }))
vi.mock('next/navigation', () => ({ usePathname: () => '/' }))

/** What the request carries: the blog_lang cookie and the request headers. */
function request(cookie?: string, sent: Record<string, string> = {}): void {
  vi.mocked(cookies).mockResolvedValue({
    get: (name: string) => (name === 'blog_lang' && cookie ? { name, value: cookie } : undefined),
  } as unknown as Awaited<ReturnType<typeof cookies>>)
  vi.mocked(headers).mockResolvedValue(
    new Headers(sent) as unknown as Awaited<ReturnType<typeof headers>>,
  )
}

type Provider = React.ReactElement<{ initialLang: string; children: React.ReactElement[] }>

/** Calls the layout directly — do not render <html> into jsdom. */
async function layout() {
  const element = (await RootLayout({
    children: React.createElement('div'),
  })) as React.ReactElement<{ lang: string; children: React.ReactElement<{ children: Provider }> }>
  const body = element.props.children
  const provider = body.props.children
  return { element, body, provider, bodyChildren: provider.props.children }
}

beforeEach(() => request())

describe('布局', () => {
  it('布局：html 的 lang 为 zh-CN，跳到正文是 body 的第一个子元素', async () => {
    const { element, body, provider, bodyChildren } = await layout()

    // <html lang="zh-CN">
    expect(element.type).toBe('html')
    expect(element.props.lang).toBe('zh-CN')

    // <body> is the single child of <html>
    expect(body.type).toBe('body')

    // The provider renders no element of its own, so its children are <body>'s
    expect(provider.type).toBe(LanguageProvider)

    // First child of <body> is the skip link
    const skipLink = bodyChildren[0] as React.ReactElement<{ href: string }>
    expect(skipLink.type).toBe('a')
    expect(skipLink.props.href).toBe('#main')
  })

  it.each([
    ['zh', '跳到正文'],
    ['en', 'Skip to content'],
  ] as const)('%s 界面的跳转链接写「%s」', async (lang, text) => {
    const { bodyChildren } = await layout()
    const { container } = render(
      <LanguageProvider initialLang={lang}>{bodyChildren[0]}</LanguageProvider>,
    )
    expect(container).toHaveTextContent(text)
  })

  it('布局：body 的最后一个子元素是页脚', async () => {
    const { bodyChildren } = await layout()
    expect(bodyChildren[bodyChildren.length - 1]?.type).toBe(SiteFooter)
  })

  it.each([
    [undefined, {}, 'zh-CN', 'zh'],
    [undefined, { 'Accept-Language': 'en-US' }, 'en', 'en'],
    ['zh', { 'Accept-Language': 'en-US' }, 'zh-CN', 'zh'],
    ['en', {}, 'en', 'en'],
  ])(
    '打开时直接是目标语言：Cookie %s、请求头 %o 时 html 为 %s',
    async (cookie, sent, htmlLang, initialLang) => {
      request(cookie, sent as Record<string, string>)
      const { element, provider } = await layout()

      expect(element.props.lang).toBe(htmlLang)
      expect(provider.props.initialLang).toBe(initialLang)
    },
  )

  it('写作页面固定中文：带 x-ui-fixed 时 html 为 zh-CN，偏好照旧交给上下文', async () => {
    request('en', { 'x-ui-fixed': 'zh' })
    const { element, provider } = await layout()

    expect(element.props.lang).toBe('zh-CN')
    expect(provider.props.initialLang).toBe('en')
  })
})
