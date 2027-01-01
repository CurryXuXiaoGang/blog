import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { cookies, headers } from 'next/headers'
import { LanguageProvider } from '@/lib/i18n/LanguageProvider'
import SubscribePage, { generateMetadata } from './page'

vi.mock('next/headers', () => ({ cookies: vi.fn(), headers: vi.fn() }))
vi.mock('next/navigation', () => ({ usePathname: () => '/subscribe' }))

const ADDRESS = 'https://blog.curryxu.com/feed.xml'

function givenRequest(acceptLanguage: string) {
  vi.mocked(cookies).mockResolvedValue({ get: () => undefined } as never)
  vi.mocked(headers).mockResolvedValue({ get: () => acceptLanguage } as never)
}

const renderPage = (lang: 'zh' | 'en' = 'zh') =>
  render(
    <LanguageProvider initialLang={lang}>
      <SubscribePage />
    </LanguageProvider>,
  )

function givenClipboard(writeText: (text: string) => Promise<void>) {
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
}

beforeEach(() => {
  givenRequest('zh-CN')
  document.title = ''
})

afterEach(() => vi.unstubAllEnvs())

describe('订阅说明页', () => {
  it.each([
    [
      'zh',
      '订阅',
      '把下面的订阅地址添加到订阅阅读器，有新文章时会自动收到。订阅里只有摘要，全文回博客看。',
      '订阅地址',
      '打开订阅源',
      '订阅 · curryxu',
    ],
    [
      'en',
      'Subscribe',
      'Add the address below to a feed reader to receive new posts. The feed has summaries only; read the full post on the blog.',
      'Feed address',
      'Open the feed',
      'Subscribe · curryxu',
    ],
  ] as const)('订阅说明页 / 中英文内容 %s', (lang, heading, help, label, open, tab) => {
    renderPage(lang)

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(heading)
    expect(screen.getByText(help)).toBeInTheDocument()
    expect(screen.getByText(label)).toBeInTheDocument()
    expect(screen.getByText(ADDRESS)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: open })).toHaveAttribute('href', '/feed.xml')
    expect(document.title).toBe(tab)
  })

  it('订阅说明页 / 地址跟随站点地址', () => {
    vi.stubEnv('PUBLIC_SITE_URL', 'http://localhost:3100')
    renderPage()

    expect(screen.getByText('http://localhost:3100/feed.xml')).toBeInTheDocument()
  })

  it('订阅说明页 / 复制订阅地址', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    givenClipboard(writeText)
    renderPage()

    fireEvent.click(screen.getByRole('button', { name: '复制' }))

    expect(await screen.findByText('已复制')).toBeInTheDocument()
    expect(writeText).toHaveBeenCalledWith(ADDRESS)
  })

  it('订阅说明页 / 复制订阅地址：剪贴板不可用', async () => {
    givenClipboard(() => Promise.reject(new Error('denied')))
    renderPage()

    fireEvent.click(screen.getByRole('button', { name: '复制' }))

    expect(await screen.findByText('复制失败')).toBeInTheDocument()
    expect(screen.getByText(ADDRESS)).toBeInTheDocument()
  })

  it.each([
    ['zh-CN', '订阅 · curryxu', '订阅', '用订阅阅读器接收博客的新文章。', 'zh_CN'],
    [
      'en-US',
      'Subscribe · curryxu',
      'Subscribe',
      'Get new posts from the blog in a feed reader.',
      'en_US',
    ],
  ])(
    '页面标题与简介 / 订阅说明页、说明里不写是谁的博客 %s',
    async (accept, title, ogTitle, description, locale) => {
      givenRequest(accept)

      const metadata = await generateMetadata()

      expect(metadata).toMatchObject({
        title,
        description,
        alternates: {
          canonical: 'https://blog.curryxu.com/subscribe',
          types: { 'application/atom+xml': ADDRESS },
        },
        openGraph: {
          title: ogTitle,
          description,
          url: 'https://blog.curryxu.com/subscribe',
          type: 'website',
          locale,
          images: [{ url: 'https://blog.curryxu.com/og-default.png', width: 1200, height: 630 }],
        },
        twitter: { card: 'summary_large_image' },
      })
      expect(metadata.description).not.toMatch(/curry/i)
      expect(metadata.robots).toBeUndefined()
    },
  )
})
