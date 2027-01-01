import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { cookies, headers } from 'next/headers'
import { listPosts, listTags } from '@/lib/api-client'
import { LanguageProvider } from '@/lib/i18n/LanguageProvider'
import TagsPage, { generateMetadata } from './page'

vi.mock('@/lib/api-client', () => ({ listPosts: vi.fn(), listTags: vi.fn() }))
vi.mock('next/headers', () => ({ cookies: vi.fn(), headers: vi.fn() }))
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  usePathname: () => '/tags',
}))

const listTagsMock = vi.mocked(listTags)
const listPostsMock = vi.mocked(listPosts)

type Search = { name?: string | string[]; page?: string | string[] }

const UNREADABLE = '文章暂时读不出来，请稍后重试'

function post(slug: string, title: string, language: 'zh' | 'en' = 'zh') {
  return {
    slug,
    title,
    summary: `${title}的摘要`,
    coverImageUrl: null,
    url: `https://blog.curryxu.com/posts/${slug}/`,
    publishedAt: '2026-12-26T17:00:00Z',
    updatedAt: '2026-12-26T17:00:00Z',
    readingMinutes: 6,
    tags: [],
    views: null,
    likes: null,
    author: null,
    language,
  }
}

function givenTags(...items: { name: string; count: number }[]) {
  listTagsMock.mockResolvedValue({ data: { items } } as never)
}

function givenPosts(items: ReturnType<typeof post>[], total = items.length, page = 1) {
  listPostsMock.mockResolvedValue({ data: { items, page, pageSize: 10, total } } as never)
}

/** What an API from before tags, a failing one and an unreachable one answer. */
const FAILURES = [
  ['404', { error: {}, response: new Response(null, { status: 404 }) }],
  ['500', { error: {}, response: new Response(null, { status: 500 }) }],
  ['no answer', { error: new TypeError('fetch failed') }],
] as const

const open = (search: Search = {}) => TagsPage({ searchParams: Promise.resolve(search) })
const renderTags = async (search: Search = {}) => render(await open(search))
const renderEnglish = async (search: Search = {}) =>
  render(<LanguageProvider initialLang="en">{await open(search)}</LanguageProvider>)
const tab = async (search: Search = {}) =>
  (await generateMetadata({ searchParams: Promise.resolve(search) })).title

async function expectNotFound(search: Search) {
  await expect(open(search)).rejects.toMatchObject({
    digest: expect.stringContaining('404'),
  })
  expect(await tab(search)).toBeUndefined()
}

const h1 = () => screen.getByRole('heading', { level: 1 })

function givenRequest(acceptLanguage: string) {
  vi.mocked(cookies).mockResolvedValue({ get: () => undefined } as never)
  vi.mocked(headers).mockResolvedValue({ get: () => acceptLanguage } as never)
}

beforeEach(() => {
  listTagsMock.mockReset()
  listPostsMock.mockReset()
  givenRequest('zh-CN')
  document.title = ''
  vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
})

afterEach(() => vi.restoreAllMocks())

describe('全部标签页', () => {
  it('全部标签页 / 只统计已发布：按接口顺序列出名称与篇数，链接带编码后的名称', async () => {
    givenTags({ name: '问&答', count: 2 }, { name: 'C#', count: 1 })
    await renderTags()

    expect(h1()).toHaveTextContent('标签')
    const links = within(screen.getByRole('list')).getAllByRole('link')
    expect(links.map((link) => link.textContent)).toEqual(['问&答 2 篇', 'C# 1 篇'])
    expect(links[0]).toHaveAttribute('href', `/tags?${new URLSearchParams({ name: '问&答' })}`)
    expect(links[1]).toHaveAttribute('href', '/tags?name=C%23')
    expect(within(links[0]!).getByText('问&答')).toHaveAttribute('lang', 'zh-CN')
    expect(document.title).toBe('标签 · curryxu')
    expect(await tab()).toBe('标签 · curryxu')
    // The index itself needs no articles.
    expect(listPostsMock).not.toHaveBeenCalled()
  })

  it('全部标签页 / 没有标签：提示与回博客首页链接', async () => {
    givenTags()
    await renderTags()

    expect(screen.getByText('还没有标签')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '回到博客首页' })).toHaveAttribute('href', '/')
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
  })

  it.each(FAILURES)('浏览页的分页与读取失败 / 索引读不到（%s）：提示与重试', async (_, answer) => {
    listTagsMock.mockResolvedValue(answer as never)
    await renderTags()

    expect(h1()).toHaveTextContent('标签')
    expect(screen.getByText(UNREADABLE)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '重试' })).toHaveAttribute('href', '/tags')
    expect(screen.queryByText('还没有标签')).not.toBeInTheDocument()
  })

  it('浏览页的语言与标题 / 英文界面', async () => {
    givenRequest('en-US')
    givenTags({ name: '示例', count: 2 }, { name: 'FastAPI', count: 1 })
    await renderEnglish()

    expect(h1()).toHaveTextContent('Tags')
    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual([
      '示例 2 posts',
      'FastAPI 1 post',
    ])
    expect(document.title).toBe('Tags · curryxu')
    expect(await tab()).toBe('Tags · curryxu')
  })

  it('浏览页的语言与标题 / 英文界面没有标签', async () => {
    givenTags()
    await renderEnglish()

    expect(screen.getByText('No tags yet')).toBeInTheDocument()
  })
})

describe('单个标签的文章', () => {
  it('单个标签的文章 / 标题用接口给的写法，按接口问到的名称取文章', async () => {
    givenTags({ name: 'FastAPI', count: 1 })
    givenPosts([post('a', '甲')])
    await renderTags({ name: 'ｆａｓｔ api' })

    expect(listTagsMock).toHaveBeenCalledWith(
      expect.objectContaining({ query: { name: 'ｆａｓｔ api' } }),
    )
    expect(listPostsMock).toHaveBeenCalledWith(
      expect.objectContaining({ query: { tag: 'ｆａｓｔ api', page: 1 } }),
    )
    expect(h1()).toHaveTextContent('标签：FastAPI')
    expect(within(h1()).getByText('FastAPI')).toHaveAttribute('lang', 'zh-CN')
    expect(screen.getByRole('link', { name: '全部标签' })).toHaveAttribute('href', '/tags')
    expect(screen.getByRole('heading', { level: 2, name: '甲' })).toBeInTheDocument()
    expect(screen.getByRole('listitem')).toHaveTextContent('甲的摘要')
    expect(document.title).toBe('标签：FastAPI · curryxu')
    expect(await tab({ name: 'ｆａｓｔ api' })).toBe('标签：FastAPI · curryxu')
  })

  it.each([[''], [['a', 'b']]])(
    '单个标签的文章 / 不存在：name=%j 是 404，不去问接口',
    async (name) => {
      givenTags({ name: '示例', count: 1 })
      await expectNotFound({ name })
      expect(listTagsMock).not.toHaveBeenCalled()
      expect(listPostsMock).not.toHaveBeenCalled()
    },
  )

  it('单个标签的文章 / 不存在或只在草稿里：索引里没有就是 404', async () => {
    givenTags()
    givenPosts([post('a', '甲')])
    await expectNotFound({ name: 'nope' })
    expect(listPostsMock).not.toHaveBeenCalled()
  })

  it('单个标签的文章 / 两次读取之间下线了：404', async () => {
    givenTags({ name: '示例', count: 1 })
    givenPosts([])
    await expectNotFound({ name: '示例' })
  })

  it.each(FAILURES)(
    '浏览页的分页与读取失败 / 索引读不到（%s）：提示与重试，不是 404，也不列文章',
    async (_, answer) => {
      listTagsMock.mockResolvedValue(answer as never)
      // An API from before tags ignores `tag` and answers with every article.
      givenPosts([post('a', '别的文章')])
      await renderTags({ name: '问&答' })

      expect(h1()).toHaveTextContent(/^标签$/)
      expect(screen.getByText(UNREADABLE)).toBeInTheDocument()
      expect(screen.getByRole('link', { name: '重试' })).toHaveAttribute(
        'href',
        `/tags?${new URLSearchParams({ name: '问&答' })}`,
      )
      expect(screen.queryByText('别的文章')).not.toBeInTheDocument()
      expect(listPostsMock).not.toHaveBeenCalled()
      expect(await tab({ name: '问&答' })).toBe('标签 · curryxu')
    },
  )

  it('浏览页的分页与读取失败 / 文章读不到：标题照常，重试指向当前页', async () => {
    givenTags({ name: '示例', count: 11 })
    listPostsMock.mockResolvedValue({ error: new TypeError('fetch failed') } as never)
    await renderTags({ name: '示例', page: '2' })

    expect(h1()).toHaveTextContent('标签：示例')
    expect(screen.getByText(UNREADABLE)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '重试' })).toHaveAttribute(
      'href',
      `/tags?${new URLSearchParams({ name: '示例' })}&page=2`,
    )
  })

  it('浏览页的分页与读取失败 / 第二页：页码加在原查询后', async () => {
    givenTags({ name: '示例', count: 21 })
    givenPosts([post('a', '甲')], 21, 2)
    await renderTags({ name: '示例', page: '2' })

    const base = `/tags?${new URLSearchParams({ name: '示例' })}`
    expect(listPostsMock).toHaveBeenCalledWith(
      expect.objectContaining({ query: { tag: '示例', page: 2 } }),
    )
    expect(screen.getByRole('link', { name: '上一页' })).toHaveAttribute('href', `${base}&page=1`)
    expect(screen.getByRole('link', { name: '下一页' })).toHaveAttribute('href', `${base}&page=3`)
  })

  it.each([['3'], ['0'], ['abc'], [['1', '2']], ['100000000000000000000000']])(
    '浏览页的分页与读取失败 / 页码不对：page=%j 是 404',
    async (page) => {
      givenTags({ name: '示例', count: 11 })
      givenPosts([], 11)
      await expectNotFound({ name: '示例', page })
    },
  )

  it('浏览页的语言与标题 / 英文界面', async () => {
    givenRequest('en-US')
    givenTags({ name: '示例', count: 1 })
    givenPosts([post('a', '甲')])
    await renderEnglish({ name: '示例' })

    expect(h1()).toHaveTextContent('Tag: 示例')
    expect(screen.getByRole('link', { name: 'All tags' })).toBeInTheDocument()
    expect(document.title).toBe('Tag: 示例 · curryxu')
    expect(await tab({ name: '示例' })).toBe('Tag: 示例 · curryxu')
  })
})

/** 甲 (Chinese), 乙 (English), 丙 (Chinese), newest first as the API lists them. */
const mixed = () => [post('c', '丙'), post('b', '乙', 'en'), post('a', '甲')]

function expectEachInItsOwnLanguage(level: number) {
  for (const [title, lang] of [
    ['丙', 'zh-CN'],
    ['乙', 'en'],
    ['甲', 'zh-CN'],
  ] as const) {
    expect(screen.getByRole('heading', { level, name: title })).toHaveAttribute('lang', lang)
    expect(screen.getByText(`${title}的摘要`)).toHaveAttribute('lang', lang)
  }
}

describe('内容保持原文并标明语言', () => {
  it('内容保持原文并标明语言 / 各处列表中英混排：标签页', async () => {
    givenTags({ name: '示例', count: 3 })
    givenPosts(mixed())
    await renderTags({ name: '示例' })

    expectEachInItsOwnLanguage(2)
    expect(within(h1()).getByText('示例')).toHaveAttribute('lang', 'zh-CN')
  })
})

describe('标签页的简介与规范地址', () => {
  const metadata = (search: Search = {}) =>
    generateMetadata({ searchParams: Promise.resolve(search) })
  const SITE = 'https://blog.curryxu.com'
  const at = (name: string) => `${SITE}/tags?${new URLSearchParams({ name })}`

  beforeEach(() => vi.stubEnv('PUBLIC_SITE_URL', undefined))
  afterEach(() => vi.unstubAllEnvs())

  it('分享卡片字段 / 标签索引与单个标签：website、界面语言、默认图', async () => {
    givenTags({ name: 'FastAPI', count: 1 })
    const index = await metadata()

    expect(index.openGraph).toMatchObject({
      type: 'website',
      locale: 'zh_CN',
      title: '标签',
      url: `${SITE}/tags`,
      images: [{ url: `${SITE}/og-default.png`, width: 1200, height: 630 }],
    })
    expect(index.twitter).toEqual({ card: 'summary_large_image' })

    givenRequest('en-US')
    givenPosts([post('a', '甲')])
    expect((await metadata({ name: 'fastapi' })).openGraph).toMatchObject({
      type: 'website',
      locale: 'en_US',
      title: 'Tag: FastAPI',
      url: at('FastAPI'),
    })
  })

  it('规范地址与收录 / 各类页面的 canonical：标签索引', async () => {
    givenTags({ name: 'FastAPI', count: 1 })
    const result = await metadata({ page: '1' })

    expect(result.alternates?.canonical).toBe(`${SITE}/tags`)
    expect(result.alternates?.types).toEqual({ 'application/atom+xml': `${SITE}/feed.xml` })
    expect(result.robots).toBeUndefined()
  })

  it.each([
    [{ name: 'fastapi' }, 'FastAPI', at('FastAPI')],
    [{ name: 'fastapi', page: '1' }, 'FastAPI', at('FastAPI')],
    [{ name: 'fastapi', page: '2' }, 'FastAPI', `${at('FastAPI')}&page=2`],
    [{ name: 'C++ & 前端' }, 'C++ & 前端', at('C++ & 前端')],
  ])(
    '规范地址与收录 / 各类页面的 canonical：%j 用接口给的写法',
    async (search, name, canonical) => {
      givenTags({ name, count: 11 })
      givenPosts([post('a', '甲')], 11)
      const result = await metadata(search)

      expect(result.alternates?.canonical).toBe(canonical)
      expect(result.robots).toBeUndefined()
    },
  )

  it.each([
    ['zh-CN', '按标签浏览博客文章。'],
    ['en-US', 'Browse blog posts by tag.'],
  ])('页面标题与简介 / 固定文案随界面语言：标签页 %s', async (lang, description) => {
    givenRequest(lang)
    givenTags({ name: '示例', count: 1 })
    givenPosts([post('a', '甲')])

    expect((await metadata()).description).toBe(description)
    expect((await metadata({ name: '示例' })).description).toBe(description)
  })

  it.each(['zh-CN', 'en-US'])('页面标题与简介 / 说明里不写是谁的博客：标签页 %s', async (lang) => {
    givenRequest(lang)
    givenTags({ name: '示例', count: 1 })
    givenPosts([post('a', '甲')])

    for (const search of [{}, { name: '示例' }]) {
      const result = await metadata(search)
      expect(result.openGraph?.description).toBe(result.description)
      expect(result.description).not.toMatch(/curry/i)
    }
  })

  it.each([['abc'], ['3']])(
    '规范地址与收录 / 打不开的分页没有 canonical：page=%s',
    async (page) => {
      givenTags({ name: '示例', count: 11 })
      givenPosts([], 11)

      expect((await metadata({ name: '示例', page })).alternates?.canonical).toBeUndefined()
    },
  )

  it.each([
    ['标签索引', {}, 'tags'],
    ['单个标签', { name: '示例' }, 'tags'],
    ['单个标签的文章', { name: '示例' }, 'posts'],
  ] as const)(
    '规范地址与收录 / 读取失败时不收录；分享卡片字段 / 读取失败时不给分享字段：%s没有 canonical 与 og 字段，也不声明 noindex',
    async (_, search, failing) => {
      const failure = { error: new TypeError('fetch failed') } as never
      givenTags({ name: '示例', count: 1 })
      if (failing === 'tags') listTagsMock.mockResolvedValue(failure)
      listPostsMock.mockResolvedValue(failure)
      const result = await metadata(search)

      expect(result.alternates?.canonical).toBeUndefined()
      expect(result.openGraph).toBeUndefined()
      expect(result.robots).toBeUndefined()
    },
  )
})
