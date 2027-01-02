import { render } from '@testing-library/react'
import { cookies, headers } from 'next/headers'
import type { ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { listPosts } from '@/lib/api-client'
import { LanguageProvider } from '@/lib/i18n/LanguageProvider'
import { logReadFailure } from '@/lib/read-failure'
import DataPage, { generateMetadata } from './page'

vi.mock('next/headers', () => ({ cookies: vi.fn(), headers: vi.fn() }))
vi.mock('next/navigation', () => ({ usePathname: () => '/write/data' }))
vi.mock('@/lib/api-client', async (original) => ({
  ...(await original<typeof import('@/lib/api-client')>()),
  listPosts: vi.fn(),
}))
vi.mock('@/lib/read-failure', () => ({ logReadFailure: vi.fn() }))

const answers = (answer: object) => vi.mocked(listPosts).mockResolvedValue(answer as never)

function givenRequest(acceptLanguage: string) {
  vi.mocked(cookies).mockResolvedValue({ get: () => undefined } as never)
  vi.mocked(headers).mockResolvedValue(new Headers({ 'accept-language': acceptLanguage }) as never)
}

beforeEach(() => {
  vi.mocked(logReadFailure).mockClear()
  vi.mocked(listPosts).mockClear()
  answers({ data: { following: false }, response: new Response(null) })
})
afterEach(() => vi.unstubAllGlobals())

const opened = (query: { refused?: string } = {}) =>
  DataPage({ searchParams: Promise.resolve(query) })

describe('写作页面外壳与收录', () => {
  it('写作页面外壳与收录 / 导出页声明不被搜索引擎收录', async () => {
    givenRequest('zh-CN')

    expect((await generateMetadata()).robots).toEqual({ index: false, follow: false })
  })

  it.each([
    ['zh-CN', '导出'],
    ['en', 'Export'],
  ])('写作页面的界面语言 / Accept-Language: %s 时标题是 %s', async (sent, title) => {
    givenRequest(sent)

    expect((await generateMetadata()).title).toBe(title)
  })

  it('写作页面的界面语言 / 标签标题跟着页面正在用的语言', async () => {
    vi.stubGlobal('Request', class {})
    vi.stubGlobal('fetch', async () => new Response(null, { status: 401 }))
    document.title = '导出'
    render(<LanguageProvider initialLang="en">{await opened()}</LanguageProvider>)

    expect(document.title).toBe('Export')
  })
})

describe('直接打开下载地址被拒时回到页面', () => {
  it('直接打开下载地址被拒时回到页面__网址里的原因交给面板', async () => {
    const query = { refused: 'export_busy' }

    const page = await opened(query)

    const { children } = page.props as { children: ReactElement[] }
    expect(children[1]?.props).toMatchObject(query)
  })
})

describe('退出页写清楚后果', () => {
  const panel = async () => {
    const { children } = (await opened()).props as { children: ReactElement[] }
    return children[1]?.props as { following: boolean }
  }

  it.each([
    ['开着', { following: true }, true],
    ['关着', { following: false }, false],
    ['旧接口没有这一项', {}, false],
  ])('退出页写清楚后果__公开文章列表说关注%s', async (_, data, following) => {
    answers({ data, response: new Response(null) })

    expect((await panel()).following).toBe(following)

    expect(listPosts).toHaveBeenCalledTimes(1)
    const [[asked]] = vi.mocked(listPosts).mock.calls as unknown as [[Record<string, unknown>]]
    expect(asked['query']).toEqual({ page: 1 })
    // the same read for whoever asks: no cookie goes with it
    expect(asked).not.toHaveProperty('headers')
    expect(logReadFailure).not.toHaveBeenCalled()
  })

  it('退出页写清楚后果__读不到开没开时按关着处理，只记读取失败', async () => {
    const failure = { response: new Response(null, { status: 500 }), error: {} }
    answers(failure)

    expect((await panel()).following).toBe(false)

    expect(logReadFailure).toHaveBeenCalledWith('write-data', failure)
  })
})
