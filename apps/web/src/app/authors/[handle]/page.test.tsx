import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { cookies, headers } from 'next/headers'
import { getAuthor, listPosts } from '@/lib/api-client'
import { LanguageProvider } from '@/lib/i18n/LanguageProvider'
import AuthorRoute, { generateMetadata } from './page'

vi.mock('@/lib/api-client', () => ({ getAuthor: vi.fn(), listPosts: vi.fn() }))
vi.mock('next/headers', () => ({ cookies: vi.fn(), headers: vi.fn() }))
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  usePathname: () => '/authors/linyi/',
}))

const NOT_FOUND = 'NEXT_HTTP_ERROR_FALLBACK;404'
const getAuthorMock = vi.mocked(getAuthor)
const listPostsMock = vi.mocked(listPosts)

function givenAuthor(postCount: number, bio = '写数据库。') {
  getAuthorMock.mockResolvedValue({
    data: { name: '林一', handle: 'linyi', bio, postCount },
  } as never)
}

function givenPosts(titles: string[], total = titles.length, page = 1) {
  const items = titles.map((title, i) => ({
    slug: `p-${i}`,
    title,
    summary: `${title}的摘要`,
    publishedAt: '2026-12-26T17:00:00Z',
    readingMinutes: 1,
    tags: ['软件'],
    views: null,
    likes: null,
    author: { name: '林一', handle: 'linyi' },
    language: 'zh',
  }))
  listPostsMock.mockResolvedValue({ data: { items, page, pageSize: 10, total } } as never)
}

const failed = { response: new Response(null, { status: 500 }) } as never

function props(page?: string, handle = 'linyi') {
  return {
    params: Promise.resolve({ handle }),
    searchParams: Promise.resolve(page === undefined ? {} : { page }),
  }
}

async function open(page?: string, lang: 'zh' | 'en' = 'zh') {
  const route = await AuthorRoute(props(page))
  return render(<LanguageProvider initialLang={lang}>{route}</LanguageProvider>)
}

let logged: string[]

beforeEach(() => {
  getAuthorMock.mockReset()
  listPostsMock.mockReset()
  vi.mocked(cookies).mockResolvedValue({ get: () => undefined } as never)
  vi.mocked(headers).mockResolvedValue({ get: () => 'zh-CN' } as never)
  vi.stubEnv('PUBLIC_SITE_URL', undefined)
  logged = []
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    logged.push(String(chunk))
    return true
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

describe('作者主页', () => {
  it('作者主页 / 只列本人已发布的文章：笔名、简介、篇数与列表', async () => {
    givenAuthor(2)
    givenPosts(['甲', '乙'])
    await open()

    expect(listPostsMock).toHaveBeenCalledWith(
      expect.objectContaining({ query: { author: 'linyi', page: 1 } }),
    )
    expect(screen.getByRole('heading', { level: 1, name: '林一' })).not.toHaveAttribute('lang')
    expect(screen.getByText('写数据库。')).toBeInTheDocument()
    expect(screen.getByText('2 篇')).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      '甲',
      '乙',
    ])
    expect(screen.queryByRole('navigation', { name: '分页' })).not.toBeInTheDocument()
  })

  it('作者主页 / 简介为空时没有简介段落', async () => {
    givenAuthor(1, '')
    givenPosts(['甲'])
    await open()

    const heading = screen.getByRole('heading', { level: 1 })
    expect(heading.nextElementSibling).toHaveTextContent('1 篇')
  })

  it('作者主页 / 分页同首页', async () => {
    givenAuthor(11)
    givenPosts(['甲'], 11, 2)
    await open('2')

    const pager = within(screen.getByRole('navigation', { name: '分页' }))
    expect(pager.getByRole('link', { name: '上一页' })).toHaveAttribute(
      'href',
      '/authors/linyi/?page=1',
    )
  })

  it('作者主页 / 还没有已发布文章：站长的主页有提示与回首页链接', async () => {
    getAuthorMock.mockResolvedValue({
      data: { name: 'curry', handle: 'curry', bio: '', postCount: 0 },
    } as never)
    givenPosts([], 0)
    render(
      <LanguageProvider initialLang="zh">
        {await AuthorRoute(props(undefined, 'curry'))}
      </LanguageProvider>,
    )

    expect(screen.getByText('还没有已发布的文章')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '回到博客首页' })).toHaveAttribute('href', '/')
    expect(screen.getByText('0 篇')).toBeInTheDocument()
  })

  it('作者主页 / 还没有已发布文章：其他作者是 404，没有笔名与简介', async () => {
    // the API answers for such a writer as for an address nobody has
    getAuthorMock.mockResolvedValue({ response: new Response(null, { status: 404 }) } as never)

    await expect(AuthorRoute(props(undefined, 'yi'))).rejects.toThrow(NOT_FOUND)
    expect(await generateMetadata(props(undefined, 'yi'))).toEqual({})
    expect(listPostsMock).not.toHaveBeenCalled()
  })

  it.each(['2', '0', 'abc'])('作者主页 / 超出页数：?page=%s 是 404', async (page) => {
    givenAuthor(1)
    givenPosts(['甲'])

    await expect(AuthorRoute(props(page))).rejects.toThrow(NOT_FOUND)
    expect(await generateMetadata(props(page))).toEqual({})
  })

  it('作者主页 / 不存在的地址：404，不记日志', async () => {
    getAuthorMock.mockResolvedValue({ response: new Response(null, { status: 404 }) } as never)

    await expect(AuthorRoute(props())).rejects.toThrow(NOT_FOUND)
    expect(listPostsMock).not.toHaveBeenCalled()
    expect(logged).toEqual([])
  })

  it('作者主页 / 不合法的地址：404，不调接口', async () => {
    await expect(AuthorRoute(props(undefined, 'Lin_Yi'))).rejects.toThrow(NOT_FOUND)
    expect(getAuthorMock).not.toHaveBeenCalled()
  })

  it.each([
    ['作者', () => getAuthorMock.mockResolvedValue(failed), '作者'],
    [
      '文章列表',
      () => {
        givenAuthor(1)
        listPostsMock.mockResolvedValue(failed)
      },
      '林一',
    ],
  ])('作者主页 / 读取失败：%s读不出来时有提示与「重试」', async (_, given, title) => {
    given()
    await open('2')

    expect(screen.getByRole('heading', { level: 1, name: title })).toBeInTheDocument()
    expect(screen.getByText('文章暂时读不出来，请稍后重试')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '重试' })).toHaveAttribute(
      'href',
      '/authors/linyi/?page=2',
    )
    expect(logged).toHaveLength(1)
    expect(JSON.parse(logged[0]!)).toMatchObject({ page: 'author', reason: 500, slug: 'linyi' })
  })

  it('作者主页 / 英文界面：界面文字是英文，笔名与简介保持原文', async () => {
    givenAuthor(1)
    givenPosts(['甲'])
    await open(undefined, 'en')

    expect(screen.getByRole('heading', { level: 1, name: '林一' })).toBeInTheDocument()
    expect(screen.getByText('写数据库。')).toBeInTheDocument()
    expect(screen.getByText('1 post')).toBeInTheDocument()
    expect(document.title).toBe('林一 · curryxu')
  })

  it.each([
    [undefined, 'https://blog.curryxu.com/authors/linyi/'],
    ['2', 'https://blog.curryxu.com/authors/linyi/?page=2'],
  ])('作者主页 / 标题与规范地址 page=%s', async (page, canonical) => {
    givenAuthor(11)
    givenPosts(['甲'], 11)
    const result = await generateMetadata(props(page))

    expect(result.title).toBe('林一 · curryxu')
    expect(result.description).toBe('写数据库。')
    expect(result.alternates?.canonical).toBe(canonical)
    expect(result.openGraph).toMatchObject({ title: '林一', url: canonical, type: 'website' })
  })

  it('作者主页 / 读取失败时不给规范地址', async () => {
    getAuthorMock.mockResolvedValue(failed)
    const result = await generateMetadata(props())

    expect(result.title).toBe('作者 · curryxu')
    expect(result.alternates).toBeUndefined()
    expect(result.robots).toBeUndefined()
  })
})

describe('作者主页的元信息', () => {
  it.each([
    [undefined, 'https://blog.curryxu.com/authors/linyi/'],
    ['2', 'https://blog.curryxu.com/authors/linyi/?page=2'],
  ])('作者主页的元信息 / 页头字段 page=%s', async (page, canonical) => {
    givenAuthor(11, '写一点方法和工具')
    givenPosts(['甲'], 11)
    const result = await generateMetadata(props(page))

    expect(result.title).toBe('林一 · curryxu')
    expect(result.description).toBe('写一点方法和工具')
    expect(result.alternates?.canonical).toBe(canonical)
  })

  it('作者主页的元信息 / 页头字段：简介为空', async () => {
    givenAuthor(1, '')
    givenPosts(['甲'])

    expect((await generateMetadata(props())).description).toBe('林一 发布的文章。')
  })

  // The API answers 404 for both: no such author, and the feature being off.
  it.each(['nobody', 'curry'])('作者主页的元信息 / 不存在或关闭：%s', async (handle) => {
    getAuthorMock.mockResolvedValue({ response: new Response(null, { status: 404 }) } as never)

    expect(await generateMetadata(props(undefined, handle))).toEqual({})
    await expect(AuthorRoute(props(undefined, handle))).rejects.toThrow(NOT_FOUND)
  })
})

describe('关注默认关闭', () => {
  const given = (followable?: boolean) => {
    getAuthorMock.mockResolvedValue({
      data: { name: '林一', handle: 'linyi', bio: '', postCount: 1, followable },
    } as never)
    givenPosts(['甲'])
  }

  it.each([false, undefined])(
    '关注默认关闭 / 作者主页：followable=%s 时没有按钮，也不留空位',
    async (followable) => {
      given(followable)
      await open()

      expect(screen.queryByRole('button', { name: '关注' })).not.toBeInTheDocument()
      // The article count is followed at once by the list: no box for a button between them.
      expect(screen.getByText('1 篇').nextElementSibling).toContainElement(screen.getByRole('list'))
    },
  )

  it('关注和取消关注 / 作者主页：能关注时篇数下面是「关注」', async () => {
    given(true)
    await open()

    const button = screen.getByRole('button', { name: '关注' })
    expect(screen.getByText('1 篇').nextElementSibling).toContainElement(button)
  })
})

describe('列表每项的内容', () => {
  it('列表每项的内容 / 作者主页：有标签链接，没有日期', async () => {
    givenAuthor(1)
    givenPosts(['甲'])
    await open()

    const item = screen.getByRole('listitem')
    expect(within(item).getByRole('link', { name: '软件' })).toHaveAttribute(
      'href',
      `/tags?${new URLSearchParams({ name: '软件' })}`,
    )
    expect(item.querySelector('time')).toBeNull()
  })
})
