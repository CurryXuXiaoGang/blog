import { render, screen, within } from '@testing-library/react'
import { cookies, headers } from 'next/headers'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { searchPosts, type SearchPage as Found } from '@/lib/api-client'
import { LanguageProvider } from '@/lib/i18n/LanguageProvider'
import type { Lang } from '@/lib/i18n/lang'
import SearchPage, { generateMetadata } from './page'

vi.mock('@/lib/api-client', () => ({ searchPosts: vi.fn() }))
vi.mock('next/headers', () => ({ cookies: vi.fn(), headers: vi.fn() }))

const searchPostsMock = vi.mocked(searchPosts)

function givenLanguage(acceptLanguage: string) {
  vi.mocked(cookies).mockResolvedValue({ get: () => undefined } as never)
  vi.mocked(headers).mockResolvedValue({ get: () => acceptLanguage } as never)
}

const plain = (text: string) => [{ text, hit: false }]

const hit = (slug: string): Found['items'][number] => ({
  slug,
  title: plain(`示例 ${slug}`),
  snippet: plain('片段'),
  publishedAt: '2026-12-10T17:00:00Z',
  language: 'zh',
})

function givenFound(items: Found['items'], total = items.length) {
  searchPostsMock.mockResolvedValue({ data: { items, total, page: 1, pageSize: 20 } } as never)
}

function givenProblem(status: number, code?: string) {
  searchPostsMock.mockResolvedValue({
    error: { detail: 'x', code },
    response: new Response(null, { status }),
  } as never)
}

async function open(q?: string | string[], lang: Lang = 'zh') {
  const page = await SearchPage({ searchParams: Promise.resolve(q === undefined ? {} : { q }) })
  return render(<LanguageProvider initialLang={lang}>{page}</LanguageProvider>)
}

/** The lines the logger writes to stdout. */
function captureLog(): string[] {
  const logged: string[] = []
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    logged.push(String(chunk))
    return true
  })
  return logged
}

beforeEach(() => {
  searchPostsMock.mockReset()
  givenLanguage('zh-CN')
})

afterEach(() => vi.restoreAllMocks())

describe('结果的排序与显示', () => {
  it('结果的排序与显示 / 标题命中排在前面：按接口的顺序列出，标出命中的字', async () => {
    givenFound([
      {
        slug: 'b',
        title: [
          { text: '示例：', hit: false },
          { text: '缓存', hit: true },
          { text: '失效', hit: false },
        ],
        snippet: plain('先说结论'),
        publishedAt: '2026-12-10T17:00:00Z',
        language: 'zh',
      },
      {
        slug: 'a',
        title: plain('示例：索引'),
        snippet: [
          { text: '…放进', hit: false },
          { text: '缓存', hit: true },
          { text: '…', hit: false },
        ],
        publishedAt: '2026-12-28T04:00:00Z',
        language: 'zh',
      },
    ])
    const { container } = await open('缓存')

    expect(searchPostsMock).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ query: { q: '缓存', page_size: 20 }, cache: 'no-store' }),
    )
    expect(screen.getByText('找到 2 篇')).toBeInTheDocument()
    expect(screen.getByRole('searchbox')).toHaveValue('缓存')
    expect([...container.querySelectorAll('mark')].map((m) => m.textContent)).toEqual([
      '缓存',
      '缓存',
    ])

    const [first, second] = screen.getAllByRole('listitem')
    const link = within(first!).getByRole('link', { name: '示例：缓存失效' })
    expect(link).toHaveAttribute('href', '/posts/b/')
    expect(link.querySelector('mark')).toHaveTextContent('缓存')
    expect(first).toHaveTextContent('2026-12-11')
    expect(within(second!).getByRole('link', { name: '示例：索引' })).toBeInTheDocument()
    expect(second).toHaveTextContent('…放进缓存…')
  })

  it('结果的排序与显示 / 超过 20 篇：说明只显示前 20 篇', async () => {
    givenFound(
      Array.from({ length: 20 }, (_, i) => hit(`p${i}`)),
      25,
    )
    await open('示例')

    expect(screen.getAllByRole('listitem')).toHaveLength(20)
    expect(screen.getByText('找到 25 篇，只显示前 20 篇')).toBeInTheDocument()
  })

  it('结果的排序与显示 / 正好 20 篇时不说只显示前 20 篇', async () => {
    givenFound(Array.from({ length: 20 }, (_, i) => hit(`p${i}`)))
    await open('示例')

    expect(screen.getByText('找到 20 篇')).toBeInTheDocument()
  })
})

describe('无法搜索的输入与空结果', () => {
  it.each([undefined, '', '  ', '\u3000'])(
    '无法搜索的输入与空结果 / 空白与符号：%j 只有搜索框，不调接口',
    async (q) => {
      const { container } = await open(q)

      expect(searchPostsMock).not.toHaveBeenCalled()
      expect(screen.getByRole('searchbox')).toBeInTheDocument()
      expect(container.querySelector('p')).toBeNull()
      expect(screen.queryByRole('link')).toBeNull()
    },
  )

  it('无法搜索的输入与空结果 / 空白与符号：接口认为是空白时也没有提示', async () => {
    givenProblem(400, 'query_blank')
    const logged = captureLog()
    const { container } = await open('\u001f')

    expect(container.querySelector('p')).toBeNull()
    expect(logged).toEqual([])
  })

  it.each([
    ['%%', 'query_no_text', '请输入文字或数字', 'Enter some letters or numbers.'],
    ['长'.repeat(51), 'query_too_long', '搜索词最多 50 个字', 'Use 50 characters or fewer.'],
  ])(
    '无法搜索的输入与空结果 / 空白与符号、超长：%s 保留原词，提示与输入框关联',
    async (q, code, zh, en) => {
      givenProblem(400, code)
      const logged = captureLog()
      const { unmount } = await open(q)

      const input = screen.getByRole('searchbox')
      expect(input).toHaveValue(q)
      expect(input).toBeInvalid()
      expect(input).toHaveAccessibleDescription(zh)
      expect(screen.queryByRole('link', { name: '重试' })).toBeNull()
      unmount()

      await open(q, 'en')
      expect(screen.getByRole('searchbox')).toHaveAccessibleDescription(en)
      expect(logged).toEqual([])
    },
  )

  it('无法搜索的输入与空结果 / 超长与无结果：没有命中', async () => {
    givenFound([])
    const { unmount } = await open('没有的词')
    expect(screen.getByText('没有找到相关的文章，换个词试试')).toBeInTheDocument()
    expect(screen.queryByRole('list')).toBeNull()
    expect(screen.queryByText(/找到 0/)).toBeNull()
    unmount()

    await open('没有的词', 'en')
    expect(screen.getByText('No posts matched. Try another word.')).toBeInTheDocument()
  })

  it('地址里有几个 q 时用第一个', async () => {
    givenFound([])
    await open(['甲', '乙'])

    expect(searchPostsMock).toHaveBeenCalledWith(
      expect.objectContaining({ query: { q: '甲', page_size: 20 } }),
    )
    expect(screen.getByRole('searchbox')).toHaveValue('甲')
  })
})

describe('限流与搜索失败', () => {
  it('限流与搜索失败 / 超过限流：中英文提示，没有「重试」，不算读取失败', async () => {
    givenProblem(429, 'search_busy')
    const logged = captureLog()
    const { unmount } = await open('缓存')
    expect(screen.getByText('搜索的人有点多，请一分钟后再试')).toBeInTheDocument()
    expect(screen.getByRole('searchbox')).toHaveValue('缓存')
    expect(screen.getByRole('searchbox')).toBeValid()
    expect(screen.queryByRole('link')).toBeNull()
    unmount()

    await open('缓存', 'en')
    expect(screen.getByText('Too many searches. Please try again in a minute.')).toBeInTheDocument()
    expect(logged).toEqual([])
  })

  it.each([
    ['接口报错', { error: { detail: 'x' }, response: new Response(null, { status: 500 }) }, 500],
    ['连不上', { error: new TypeError('fetch failed: 甲 &') }, 'TypeError'],
    // A 400 this page has no words for, such as the framework's own.
    ['不认识的 400', { error: {}, response: new Response(null, { status: 400 }) }, 400],
  ])(
    '限流与搜索失败 / 接口不可用：%s 时保留原词，「重试」指向当前地址，日志不含词',
    async (_, answer, reason) => {
      searchPostsMock.mockResolvedValue(answer as never)
      const logged = captureLog()
      await open('甲 &')

      expect(screen.getByRole('searchbox')).toHaveValue('甲 &')
      const retry = screen.getByRole('link', { name: '重试' })
      expect(retry).toHaveAttribute('href', '/search?q=%E7%94%B2%20%26')
      // One block with the message, as on the home page.
      expect(screen.getByText('搜索暂时用不了，请稍后重试').parentElement).toBe(retry.parentElement)
      expect(retry.parentElement!.childNodes).toHaveLength(2)
      expect(logged).toHaveLength(1)
      const { time, ...line } = JSON.parse(logged[0]!) as Record<string, unknown>
      expect(time).toEqual(expect.any(String))
      expect(line).toEqual({ level: 'warn', event: 'read-failed', page: 'search', reason })
    },
  )

  it('限流与搜索失败 / 接口不可用：英文提示与「Try again」', async () => {
    searchPostsMock.mockResolvedValue({ error: new TypeError('fetch failed') } as never)
    captureLog()
    await open('a', 'en')

    expect(
      screen.getByText('Search isn’t available right now. Please try again later.'),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Try again' })).toHaveAttribute('href', '/search?q=a')
  })
})

describe('搜索页不被收录', () => {
  it('搜索页不被收录 / 带词与不带词的搜索页：noindex、nofollow，标题固定', async () => {
    expect(await generateMetadata()).toEqual({
      title: '搜索 · curryxu',
      robots: { index: false, follow: false },
    })
    givenLanguage('en-US')
    expect((await generateMetadata()).title).toBe('Search · curryxu')
  })
})

describe('搜索界面的语言与可访问性', () => {
  it('搜索界面的语言与可访问性 / 英文界面：篇数是英文，标题与片段保持原文并标 zh-CN', async () => {
    givenFound([hit('a'), hit('b')])
    const { unmount } = await open('示例', 'en')

    expect(screen.getByRole('heading', { level: 1, name: 'Search' })).toBeInTheDocument()
    expect(screen.getByText('Found: 2')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: '示例 a' })).toHaveAttribute(
      'lang',
      'zh-CN',
    )
    expect(screen.getAllByText('片段')[0]).toHaveAttribute('lang', 'zh-CN')
    expect(screen.getAllByRole('listitem')[0]).not.toHaveAttribute('lang')
    expect(document.title).toBe('Search · curryxu')
    unmount()

    givenFound([hit('a')], 25)
    await open('示例', 'en')
    expect(screen.getByText('Showing the first 20 of 25')).toBeInTheDocument()
  })

  it('内容保持原文并标明语言 / 旧后端的回应没有语言：搜索结果标 zh-CN', async () => {
    givenFound([{ ...hit('a'), language: undefined } as never])
    await open('示例')

    expect(screen.getByRole('heading', { level: 2, name: '示例 a' })).toHaveAttribute(
      'lang',
      'zh-CN',
    )
    expect(screen.getByText('片段')).toHaveAttribute('lang', 'zh-CN')
  })

  it('搜索界面的语言与可访问性 / 中英结果混排：标题与片段各按那篇的语言', async () => {
    givenFound([{ ...hit('a'), language: 'en', snippet: plain('English snippet') }, hit('b')])
    await open('示例')

    expect(screen.getByRole('heading', { level: 2, name: '示例 a' })).toHaveAttribute('lang', 'en')
    expect(screen.getByText('English snippet')).toHaveAttribute('lang', 'en')
    expect(screen.getByRole('heading', { level: 2, name: '示例 b' })).toHaveAttribute(
      'lang',
      'zh-CN',
    )
    expect(screen.getByText('片段')).toHaveAttribute('lang', 'zh-CN')
  })
})

describe('搜索结果与相关文章署名', () => {
  it.each([
    ['zh', '已注销的作者'],
    ['en', 'Former author'],
  ] as const)('匿名文章的署名 / 搜索结果（%s）：写署名，不链接作者主页', async (lang, shown) => {
    givenFound([{ ...hit('a'), author: { name: '已注销的作者', handle: null, departed: true } }])
    await open('x', lang)

    const item = screen.getByRole('listitem')
    expect(within(item).getAllByRole('link')).toHaveLength(1)
    expect(item).toHaveTextContent(`${shown} · 2026-12-11`)
  })

  it('搜索结果与相关文章署名 / 结果带笔名：链到作者主页，不在标着语言的元素里，排在日期前', async () => {
    givenFound([{ ...hit('a'), author: { name: '林一', handle: 'linyi', departed: false } }])
    await open('示例')

    const author = screen.getByRole('link', { name: '林一' })
    expect(author).toHaveAttribute('href', '/authors/linyi/')
    expect(author.closest('li[lang], li [lang]')).toBeNull()
    expect(author).toHaveClass('author-target')
    expect(author.parentElement).toHaveTextContent('林一 · 2026-12-11')
  })

  it.each([undefined, null])(
    '搜索结果与相关文章署名 / 归属账号没有资料、开关关闭：author 是 %s 时不多任何链接与文字',
    async (author) => {
      givenFound([{ ...hit('a'), author }])
      await open('示例')

      const item = screen.getByRole('listitem')
      expect(within(item).getAllByRole('link')).toHaveLength(1)
      expect(item.textContent).toBe('示例 a2026-12-11片段')
      expect(within(item).getByText('2026-12-11').parentElement!.className).not.toContain(' ')
    },
  )
})
