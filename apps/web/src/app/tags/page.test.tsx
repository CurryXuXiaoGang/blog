import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { cookies, headers } from 'next/headers'
import { useAccountEntry } from '@/lib/account/AccountEntryProvider'
import { getOpenWriting, listPosts, listTags } from '@/lib/api-client'
import { LanguageProvider } from '@/lib/i18n/LanguageProvider'
import TagsPage, { generateMetadata } from './page'

vi.mock('@/lib/api-client', () => ({
  getOpenWriting: vi.fn(),
  listPosts: vi.fn(),
  listTags: vi.fn(),
}))
vi.mock('@/lib/account/AccountEntryProvider', () => ({ useAccountEntry: vi.fn() }))
vi.mock('next/headers', () => ({ cookies: vi.fn(), headers: vi.fn() }))
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  usePathname: () => '/tags',
}))

const listTagsMock = vi.mocked(listTags)
const listPostsMock = vi.mocked(listPosts)

type Search = { name?: string | string[]; page?: string | string[]; sort?: string | string[] }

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
    tags: [] as string[],
    views: null as number | null,
    likes: null as number | null,
    author: null,
    language,
  }
}

function givenTags(...items: { name: string; count: number }[]) {
  listTagsMock.mockResolvedValue({ data: { items } } as never)
}

function givenPosts(
  items: ReturnType<typeof post>[],
  total = items.length,
  page = 1,
  sorts?: string[],
) {
  listPostsMock.mockResolvedValue({ data: { items, page, pageSize: 10, total, sorts } } as never)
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

function givenReader(entry: 'signed-in' | 'signed-out') {
  vi.mocked(useAccountEntry).mockReturnValue({ entry, authUrl: 'https://auth.example' })
}

/** What the API says about open writing: 404 is its answer while it is switched off. */
function givenOpenWriting(status: 200 | 404 | 500) {
  const response = new Response(null, { status })
  vi.mocked(getOpenWriting).mockResolvedValue(
    (status === 200 ? { data: {}, response } : { error: {}, response }) as never,
  )
}

beforeEach(() => {
  givenReader('signed-out')
  vi.mocked(getOpenWriting).mockReset()
  givenOpenWriting(404)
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

describe('分类页', () => {
  const metadata = (search: Search) => generateMetadata({ searchParams: Promise.resolve(search) })
  const SITE = 'https://blog.curryxu.com'
  const addressOf = (name: string) => `/tags?${new URLSearchParams({ name })}`
  const h2 = () => screen.getByRole('heading', { level: 2 })
  const nav = () => screen.getByRole('navigation', { name: '分类' })
  const current = () =>
    within(nav())
      .getAllByRole('link')
      .filter((link) => link.getAttribute('aria-current') === 'page')
      .map((link) => link.textContent)

  beforeEach(() => vi.stubEnv('PUBLIC_SITE_URL', undefined))
  afterEach(() => vi.unstubAllEnvs())

  it.each([['硬件'], ['生活']])(
    '分类页 / 没有文章的分类：%s 显示版式与「还没有文章」',
    async (name) => {
      givenTags()
      givenPosts([])
      await renderTags({ name })

      // The list is asked too: only its answer says whether there are tabs.
      expect(listPostsMock).toHaveBeenCalledTimes(1)
      expect(h1()).toHaveTextContent(/^博客$/)
      expect(h2()).toHaveTextContent(name)
      expect(current()).toEqual([name])
      expect(within(nav()).getAllByRole('link')).toHaveLength(12)
      expect(screen.getByRole('search')).toBeInTheDocument()
      expect(screen.getByText('还没有文章')).toBeInTheDocument()
      expect(screen.queryByRole('heading', { level: 3 })).not.toBeInTheDocument()
      expect(document.title).toBe(`${name} · curryxu`)
      expect((await metadata({ name })).alternates?.canonical).toBe(`${SITE}${addressOf(name)}`)
    },
  )

  it('分类页 / 没有文章的分类：第 2 页是 404', async () => {
    givenTags()
    givenPosts([])
    const search = { name: '硬件', page: '2' }
    await expect(open(search)).rejects.toMatchObject({ digest: expect.stringContaining('404') })
    // Counted before the metadata: outside a request, nothing shares the read with it.
    expect(listPostsMock).toHaveBeenCalledTimes(1)
    expect(await tab(search)).toBeUndefined()
  })

  it('分类页 / 两次读取之间下线了：显示「还没有文章」而不是 404', async () => {
    givenTags({ name: 'AI', count: 1 })
    givenPosts([])
    await renderTags({ name: 'AI' })

    expect(screen.getByText('还没有文章')).toBeInTheDocument()
    expect(current()).toEqual(['AI'])
  })

  it.each([['ai'], ['ＡＩ'], ['AI']])(
    '分类页 / 写法不同只有一个规范地址：name=%s',
    async (name) => {
      givenTags({ name: 'ai', count: 1 })
      givenPosts([post('a', '甲')])
      await renderTags({ name })

      expect(listPostsMock).toHaveBeenCalledWith(
        expect.objectContaining({ query: { tag: name, page: 1 } }),
      )
      expect(h2()).toHaveTextContent(/^AI$/)
      expect(screen.getByRole('heading', { level: 3, name: '甲' })).toBeInTheDocument()
      const result = await metadata({ name })
      expect(result.title).toBe('AI · curryxu')
      expect(result.description).toBe('按标签浏览博客文章。')
      expect(result.openGraph).toMatchObject({ title: 'AI', url: `${SITE}/tags?name=AI` })
      expect(result.alternates?.canonical).toBe(`${SITE}/tags?name=AI`)
    },
  )

  it('分类页 / 第二页：当前项不变，canonical 带页码', async () => {
    givenTags({ name: 'AI', count: 11 })
    givenPosts([post('a', '甲')], 11, 2)
    await renderTags({ name: 'AI', page: '2' })

    expect(current()).toEqual(['AI'])
    expect(screen.getByRole('link', { name: '上一页' })).toHaveAttribute(
      'href',
      '/tags?name=AI&page=1',
    )
    expect((await metadata({ name: 'AI', page: '2' })).alternates?.canonical).toBe(
      `${SITE}/tags?name=AI&page=2`,
    )
  })

  it('分类页 / 第二页：分页链接沿用请求里的写法', async () => {
    givenTags({ name: 'AI', count: 11 })
    givenPosts([post('a', '甲')], 11, 2)
    await renderTags({ name: 'ａｉ', page: '2' })

    expect(current()).toEqual(['AI'])
    expect(screen.getByRole('link', { name: '上一页' })).toHaveAttribute(
      'href',
      `${addressOf('ａｉ')}&page=1`,
    )
  })

  it.each([['3'], ['0'], ['abc']])('分类页 / 第二页：page=%s 超出范围是 404', async (page) => {
    givenTags({ name: 'AI', count: 11 })
    givenPosts([], 11)
    await expectNotFound({ name: 'AI', page })
  })

  async function expectReadFailed(search: Search, here: string) {
    await renderTags(search)

    expect(h1()).toHaveTextContent(/^博客$/)
    expect(h2()).toHaveTextContent(/^AI$/)
    expect(current()).toEqual(['AI'])
    expect(within(nav()).getAllByRole('link')).toHaveLength(12)
    expect(screen.getByText(UNREADABLE)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '重试' })).toHaveAttribute('href', here)
    expect(screen.queryByText('还没有文章')).not.toBeInTheDocument()
    expect(document.title).toBe('AI · curryxu')
    const result = await metadata(search)
    expect(result.title).toBe('AI · curryxu')
    expect(result.alternates).toBeUndefined()
    expect(result.openGraph).toBeUndefined()
    expect(result.robots).toBeUndefined()
  }

  it.each(FAILURES)('分类页 / 读取失败（%s）：分类仍在，提示与重试', async (_, answer) => {
    listTagsMock.mockResolvedValue(answer as never)
    // An API from before tags ignores `tag` and answers with every article.
    givenPosts([post('a', '别的文章')])
    await expectReadFailed({ name: 'AI' }, '/tags?name=AI')

    expect(screen.queryByText('别的文章')).not.toBeInTheDocument()
    expect(listPostsMock).not.toHaveBeenCalled()
  })

  it('分类页 / 读取失败：只有文章读不到', async () => {
    givenTags({ name: 'AI', count: 1 })
    listPostsMock.mockResolvedValue({ error: new TypeError('fetch failed') } as never)
    await expectReadFailed({ name: 'AI' }, '/tags?name=AI')
  })

  it('分类页 / 读取失败：第 2 页的「重试」带页码', async () => {
    givenTags({ name: 'AI', count: 11 })
    listPostsMock.mockResolvedValue({ error: new TypeError('fetch failed') } as never)
    await expectReadFailed({ name: 'AI', page: '2' }, '/tags?name=AI&page=2')
  })

  const ON = ['latest', 'likes']
  const sortNav = (name = '排序') => screen.queryByRole('navigation', { name })
  const tabs = (name = '排序') =>
    within(sortNav(name)!)
      .getAllByRole('link')
      .map((link) => [
        link.textContent,
        link.getAttribute('href'),
        link.getAttribute('aria-current'),
      ])

  it('最新与最热页签 / 在分类里看最热：按点赞数问接口，页签、翻页与规范地址', async () => {
    const search = { name: 'ai', sort: 'hot', page: '2' }
    givenTags({ name: 'AI', count: 21 })
    givenPosts([post('a', '甲')], 21, 2, ON)
    await renderTags(search)

    expect(listPostsMock).toHaveBeenCalledWith(
      expect.objectContaining({ query: { tag: 'ai', page: 2, sort: 'likes' } }),
    )
    expect(current()).toEqual(['AI'])
    expect(tabs()).toEqual([
      ['最新', '/tags?name=ai', null],
      ['最热', '/tags?name=ai&sort=hot', 'page'],
    ])
    expect(screen.getByRole('link', { name: '上一页' })).toHaveAttribute(
      'href',
      '/tags?name=ai&sort=hot&page=1',
    )
    expect(screen.getByRole('link', { name: '下一页' })).toHaveAttribute(
      'href',
      '/tags?name=ai&sort=hot&page=3',
    )
    // The heading stays the category's name, for screen readers only.
    expect(h2()).toHaveTextContent(/^AI$/)
    expect(h2().className).toMatch(/srOnly/)
    expect(document.title).toBe('AI · 最热 · curryxu')
    const result = await metadata(search)
    expect(result.title).toBe('AI · 最热 · curryxu')
    expect(result.alternates?.canonical).toBe(`${SITE}/tags?name=AI&sort=hot&page=2`)
  })

  it('最新与最热页签 / 在分类里看最热：「最新」是当前项，问接口不带 sort', async () => {
    givenTags({ name: 'AI', count: 1 })
    givenPosts([post('a', '甲')], 1, 1, ON)
    await renderTags({ name: 'AI' })

    expect(listPostsMock).toHaveBeenCalledWith(
      expect.objectContaining({ query: { tag: 'AI', page: 1 } }),
    )
    expect(tabs()).toEqual([
      ['最新', '/tags?name=AI', 'page'],
      ['最热', '/tags?name=AI&sort=hot', null],
    ])
    expect(h2().className).toMatch(/srOnly/)
  })

  it.each([
    ['zh-CN', 'zh', 'AI · 最热', '最热'],
    ['en-US', 'en', 'AI · Most liked', 'Most liked'],
  ] as const)(
    '排行榜与最热的元信息 / 规范地址与分享字段、英文的说明与分享标题：分类最热 %s',
    async (accept, lang, ogTitle, tabName) => {
      givenRequest(accept)
      givenTags({ name: 'AI', count: 1 })
      givenPosts([post('a', '甲')], 1, 1, ON)
      const search = { name: 'ai', sort: 'hot', page: '1' }
      render(<LanguageProvider initialLang={lang}>{await open(search)}</LanguageProvider>)

      expect(screen.getByRole('link', { name: tabName })).toHaveAttribute('aria-current', 'page')
      expect(document.title).toBe(`${ogTitle} · curryxu`)
      const latest = await metadata({ name: 'ai' })
      const hot = await metadata(search)
      expect(hot.title).toBe(`${ogTitle} · curryxu`)
      expect(hot.openGraph).toMatchObject({
        title: ogTitle,
        url: `${SITE}/tags?name=AI&sort=hot`,
        description: latest.description,
        images: [{ url: `${SITE}/og-default.png` }],
      })
      expect(hot.description).toBe(latest.description)
      expect(hot.alternates?.canonical).toBe(`${SITE}/tags?name=AI&sort=hot`)
      expect(hot.robots).toBeUndefined()
    },
  )

  it.each([[{ name: '硬件' }], [{ name: '硬件', sort: 'hot' }]])(
    '最新与最热页签 / 没有文章的分类：%j 有页签与「还没有文章」',
    async (search) => {
      givenTags()
      givenPosts([], 0, 1, ON)
      await renderTags(search)

      expect(tabs().map(([text]) => text)).toEqual(['最新', '最热'])
      expect(screen.getByText('还没有文章')).toBeInTheDocument()
    },
  )

  it('最新与最热页签 / 没有文章的分类：列表读不到时说读不出来，不说「还没有文章」', async () => {
    givenTags()
    listPostsMock.mockResolvedValue({ error: new TypeError('fetch failed') } as never)
    await renderTags({ name: '硬件' })

    expect(screen.getByText(UNREADABLE)).toBeInTheDocument()
    expect(screen.queryByText('还没有文章')).not.toBeInTheDocument()
    expect(sortNav()).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: '重试' })).toHaveAttribute('href', addressOf('硬件'))
    expect((await metadata({ name: '硬件' })).alternates).toBeUndefined()
  })

  it.each([
    ['接口回 404', { error: {}, response: new Response(null, { status: 404 }) }],
    ['旧接口没有 sorts', { data: { items: [], page: 1, pageSize: 10, total: 0 } }],
    [
      '接口只提供 latest',
      { data: { items: [], page: 1, pageSize: 10, total: 0, sorts: ['latest'] } },
    ],
  ])('最新与最热页签 / 关着：分类的 sort=hot 在%s时是 404', async (_, answer) => {
    givenTags({ name: 'AI', count: 1 })
    listPostsMock.mockResolvedValue(answer as never)
    await expectNotFound({ name: 'AI', sort: 'hot' })
  })

  it.each(['latest', 'x', '', ['hot', 'hot']])(
    '最新与最热页签 / 每份列表一个地址：分类的 sort=%j 是 404，不问接口',
    async (sort) => {
      await expectNotFound({ name: 'AI', sort })
      expect(listTagsMock).not.toHaveBeenCalled()
      expect(listPostsMock).not.toHaveBeenCalled()
    },
  )

  it.each(['hot', 'latest', 'x'])(
    '最新与最热页签 / 每份列表一个地址：分类以外的标签带 sort=%s 是 404',
    async (sort) => {
      givenTags({ name: '示例', count: 1 })
      givenPosts([post('a', '甲')], 1, 1, ON)
      await expectNotFound({ name: '示例', sort })
    },
  )

  it('最新与最热页签 / 每份列表一个地址：分类以外的标签页没有页签', async () => {
    givenTags({ name: '示例', count: 1 })
    givenPosts([post('a', '甲')], 1, 1, ON)
    await renderTags({ name: '示例' })

    expect(sortNav()).not.toBeInTheDocument()
  })

  it('最新与最热页签 / 每份列表一个地址：标签总表不认 sort', async () => {
    givenTags({ name: 'AI', count: 1 })
    await renderTags({ sort: 'x' })

    expect(h1()).toHaveTextContent('标签')
    expect((await metadata({ sort: 'x' })).alternates?.canonical).toBe(`${SITE}/tags`)
  })

  it.each([['tags'], ['posts']])(
    '最新与最热页签 / 在分类里看最热：%s 接口读不到时没有页签，「重试」带 sort 与 page',
    async (failing) => {
      const failure = { error: new TypeError('fetch failed') } as never
      const search = { name: 'AI', sort: 'hot', page: '2' }
      givenTags({ name: 'AI', count: 11 })
      if (failing === 'tags') listTagsMock.mockResolvedValue(failure)
      listPostsMock.mockResolvedValue(failure)
      await renderTags(search)

      expect(h2()).toHaveTextContent(/^AI$/)
      expect(sortNav()).not.toBeInTheDocument()
      expect(screen.getByRole('link', { name: '重试' })).toHaveAttribute(
        'href',
        '/tags?name=AI&sort=hot&page=2',
      )
      expect(document.title).toBe('AI · 最热 · curryxu')
      const result = await metadata(search)
      expect(result.title).toBe('AI · 最热 · curryxu')
      expect(result.alternates).toBeUndefined()
      expect(result.openGraph).toBeUndefined()
      expect(result.robots).toBeUndefined()
    },
  )

  it('分类页 / 名称里带分类名的标签仍是标签页', async () => {
    givenTags({ name: 'AI 工具', count: 1 })
    givenPosts([post('a', '甲')])
    await renderTags({ name: 'AI 工具' })

    expect(h1()).toHaveTextContent('标签：AI 工具')
    expect(screen.queryByRole('navigation', { name: '分类' })).not.toBeInTheDocument()
    givenTags()
    await expectNotFound({ name: 'AI 工具' })
  })

  it.each([
    ['zh-CN', 'zh', '软件 · curryxu'],
    ['en-US', 'en', 'Software · curryxu'],
  ] as const)('浏览页的语言与标题 / 分类的标题随语言：%s', async (accept, lang, title) => {
    givenRequest(accept)
    givenTags({ name: '软件', count: 1 })
    givenPosts([post('a', '甲')])
    render(<LanguageProvider initialLang={lang}>{await open({ name: '软件' })}</LanguageProvider>)

    expect(document.title).toBe(title)
    expect(await tab({ name: '软件' })).toBe(title)
  })

  it('分类导航 / 还没有的功能不出现', async () => {
    givenTags({ name: '生活', count: 1 })
    givenPosts([post('a', '甲')])
    const { container } = await renderTags({ name: '生活' })

    expect(container).not.toHaveTextContent(/喜欢/)
  })

  const rankingLink = () => within(nav()).queryByRole('link', { name: '排行榜' })

  it('分类导航 / 中文界面：阅读量开着时分类页有「排行榜」', async () => {
    givenTags({ name: '生活', count: 1 })
    givenPosts([post('a', '甲')], 1, 1, ['latest', 'views'])
    await renderTags({ name: '生活' })

    expect(rankingLink()).toHaveAttribute('href', '/ranking')
    expect(current()).toEqual(['生活'])
  })

  it.each([
    [
      '接口不提供 views',
      { data: { items: [], page: 1, pageSize: 10, total: 0, sorts: ['latest'] } },
    ],
    ['旧接口没有 sorts', { data: { items: [], page: 1, pageSize: 10, total: 0 } }],
    ['列表读不到', { error: new TypeError('fetch failed') }],
  ])('分类导航 / 阅读量关着：分类页在%s时没有「排行榜」', async (_, answer) => {
    givenTags({ name: '生活', count: 1 })
    listPostsMock.mockResolvedValue(answer as never)
    await renderTags({ name: '生活' })

    expect(rankingLink()).not.toBeInTheDocument()
  })
})

describe('列表每项的内容', () => {
  it('列表每项的内容 / 标签页：有标签链接，没有日期', async () => {
    givenTags({ name: '示例', count: 1 })
    givenPosts([{ ...post('a', '甲'), tags: ['树莓派'] }])
    await renderTags({ name: '示例' })

    const item = screen.getByRole('listitem')
    expect(within(item).getByRole('link', { name: '树莓派' })).toHaveAttribute(
      'href',
      `/tags?${new URLSearchParams({ name: '树莓派' })}`,
    )
    expect(item.querySelector('time')).toBeNull()
  })
})

describe('分类页的写文章入口', () => {
  const writeLink = (name = '写文章') => screen.queryByRole('link', { name })
  const givenCategory = () => {
    givenTags({ name: '软件', count: 1 })
    givenPosts([post('a', '甲')])
  }

  it.each([
    ['zh', '写文章'],
    ['en', 'Write'],
  ] as const)('首页的写文章入口 / 开启时没登录也有写文章（%s）', async (lang, name) => {
    givenOpenWriting(200)
    givenCategory()
    render(<LanguageProvider initialLang={lang}>{await open({ name: '软件' })}</LanguageProvider>)

    expect(writeLink(name)!.getAttribute('href')).toContain('/login?next=')
  })

  it('首页的写文章入口 / 关着时只给登录的人：登录后指向 /write', async () => {
    givenReader('signed-in')
    givenCategory()
    await renderTags({ name: '软件' })

    expect(writeLink()).toHaveAttribute('href', '/write')
  })

  it('首页的写文章入口 / 关着时只给登录的人：没登录看不到', async () => {
    givenCategory()
    await renderTags({ name: '软件' })

    expect(writeLink()).not.toBeInTheDocument()
    expect(document.querySelector('a[href^="/write"]')).toBeNull()
  })

  it.each([
    ['没有文章', () => givenPosts([])],
    [
      '读不出来',
      () => listPostsMock.mockResolvedValue({ error: new TypeError('fetch failed') } as never),
    ],
  ])('首页的写文章入口 / 列表%s时照样有', async (_, givenList) => {
    givenOpenWriting(200)
    givenTags({ name: '软件', count: 1 })
    givenList()
    await renderTags({ name: '软件' })

    expect(writeLink()).toBeInTheDocument()
  })

  it.each([
    [500, [{ level: 'warn', event: 'read-failed', page: 'tags', reason: 500 }]],
    [404, []],
  ] as const)('首页的写文章入口 / 开关读不出来：%s', async (status, lines) => {
    const logged: string[] = []
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      logged.push(String(chunk))
      return true
    })
    givenOpenWriting(status)
    givenCategory()
    await renderTags({ name: '软件' })

    expect(writeLink()).not.toBeInTheDocument()
    expect(logged.map((line) => JSON.parse(line) as object)).toMatchObject(lines)
    expect(logged).toHaveLength(lines.length)
  })

  it.each([
    ['普通标签页', { name: '树莓派' }],
    ['/tags', {}],
  ])('首页的写文章入口 / 其他页面照旧没有：%s不读开关', async (_, search) => {
    givenReader('signed-in')
    givenOpenWriting(200)
    givenTags({ name: '树莓派', count: 1 })
    givenPosts([post('a', '甲')])
    await renderTags(search)

    expect(writeLink()).not.toBeInTheDocument()
    expect(getOpenWriting).not.toHaveBeenCalled()
  })
})
