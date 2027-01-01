import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { cookies, headers } from 'next/headers'
import { listMonths, listPosts } from '@/lib/api-client'
import { LanguageProvider, useI18n } from '@/lib/i18n/LanguageProvider'
import { monthLabel } from '@/features/post-browsing'
import ArchivePage, { generateMetadata } from './page'

vi.mock('@/lib/api-client', () => ({ listPosts: vi.fn(), listMonths: vi.fn() }))
vi.mock('next/headers', () => ({ cookies: vi.fn(), headers: vi.fn() }))
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  usePathname: () => '/archive',
}))

const listMonthsMock = vi.mocked(listMonths)
const listPostsMock = vi.mocked(listPosts)

type Search = { month?: string | string[]; page?: string | string[] }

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

function givenPosts(items: ReturnType<typeof post>[], total = items.length, page = 1) {
  listPostsMock.mockResolvedValue({ data: { items, page, pageSize: 10, total } } as never)
}

/** What an API from before tags, a failing one and an unreachable one answer. */
const FAILURES = [
  ['404', { error: {}, response: new Response(null, { status: 404 }) }],
  ['500', { error: {}, response: new Response(null, { status: 500 }) }],
  ['no answer', { error: new TypeError('fetch failed') }],
] as const

function givenMonths(...items: { month: string; count: number }[]) {
  listMonthsMock.mockResolvedValue({ data: { items } } as never)
}

const DECEMBER = { month: '2026-12', count: 11 }
const NOVEMBER = { month: '2026-11', count: 1 }

const open = (search: Search = {}) => ArchivePage({ searchParams: Promise.resolve(search) })
const renderArchive = async (search: Search = {}) => render(await open(search))
const tab = async (search: Search = {}) =>
  (await generateMetadata({ searchParams: Promise.resolve(search) })).title

async function expectNotFound(search: Search) {
  await expect(open(search)).rejects.toMatchObject({
    digest: expect.stringContaining('404'),
  })
  expect(await tab(search)).toBeUndefined()
}

const h1 = () => screen.getByRole('heading', { level: 1 })
const h2 = () => screen.getByRole('heading', { level: 2 })
const current = () => document.querySelectorAll('[aria-current="page"]')

function givenRequest(acceptLanguage: string) {
  vi.mocked(cookies).mockResolvedValue({ get: () => undefined } as never)
  vi.mocked(headers).mockResolvedValue({ get: () => acceptLanguage } as never)
}

function SwitchToChinese() {
  const { setLang } = useI18n()
  return <button onClick={() => setLang('zh')}>to zh</button>
}

beforeEach(() => {
  listMonthsMock.mockReset()
  listPostsMock.mockReset()
  givenRequest('zh-CN')
  document.title = ''
  vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
})

afterEach(() => vi.restoreAllMocks())

describe('月份名', () => {
  it.each([
    ['2026-12', '2026 年 12 月', 'December 2026'],
    ['2027-01', '2027 年 1 月', 'January 2027'],
  ])('按月归档页 / %s', (month, zh, en) => {
    expect(monthLabel('zh', month)).toBe(zh)
    expect(monthLabel('en', month)).toBe(en)
  })
})

describe('按月归档页', () => {
  it('按月归档页 / 默认最新月份：月份与篇数按接口顺序，当前月份有标记', async () => {
    givenMonths(DECEMBER, NOVEMBER)
    givenPosts([{ ...post('a', '甲'), views: 1204, tags: ['软件'] }], 11)
    await renderArchive()

    expect(listPostsMock).toHaveBeenCalledWith(
      expect.objectContaining({ query: { month: '2026-12', page: 1 } }),
    )
    expect(h1()).toHaveTextContent('归档')
    const [months, posts] = screen.getAllByRole('list')
    const rows = within(months!).getAllByRole('listitem')
    expect(rows.map((row) => row.textContent)).toEqual([
      '2026 年 12 月 11 篇',
      '2026 年 11 月 1 篇',
    ])
    const links = within(months!).getAllByRole('link')
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/archive?month=2026-12',
      '/archive?month=2026-11',
    ])
    expect([...current()]).toEqual([links[0]])
    expect(h2()).toHaveTextContent('2026 年 12 月')
    expect(within(posts!).getByRole('heading', { level: 3, name: '甲' })).toBeInTheDocument()
    expect(posts).toHaveTextContent('甲的摘要')
    expect(posts).toHaveTextContent('2026-12-27')
    expect(within(posts!).getByText('1.2k')).toBeInTheDocument()
    expect(within(posts!).getByRole('link', { name: '软件' })).toHaveAttribute(
      'href',
      `/tags?${new URLSearchParams({ name: '软件' })}`,
    )
    expect(document.title).toBe('归档 · curryxu')
    expect(await tab()).toBe('归档 · curryxu')
  })

  it('按月归档页 / 指定月份', async () => {
    givenMonths(DECEMBER, NOVEMBER)
    givenPosts([post('a', '甲')])
    await renderArchive({ month: '2026-11' })

    expect(listPostsMock).toHaveBeenCalledWith(
      expect.objectContaining({ query: { month: '2026-11', page: 1 } }),
    )
    expect(h2()).toHaveTextContent('2026 年 11 月')
    expect(current()).toHaveLength(1)
    expect(current()[0]).toHaveAttribute('href', '/archive?month=2026-11')
  })

  it.each([['2000-01'], ['2026-13'], ['abc'], [''], [['2026-12', '2026-11']]])(
    '按月归档页 / 不存在的月份：month=%j 是 404，不取文章',
    async (month) => {
      givenMonths(DECEMBER, NOVEMBER)
      givenPosts([post('a', '甲')])
      await expectNotFound({ month })
      expect(listPostsMock).not.toHaveBeenCalled()
    },
  )

  it('按月归档页 / 没有文章：提示与回博客首页链接', async () => {
    givenMonths()
    await renderArchive()

    expect(h1()).toHaveTextContent('归档')
    expect(screen.getByText('还没有文章')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '回到博客首页' })).toHaveAttribute('href', '/')
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
    expect(listPostsMock).not.toHaveBeenCalled()
  })

  it('按月归档页 / 没有任何月份时指定月份也是 404', async () => {
    givenMonths()
    await expectNotFound({ month: '2026-12' })
  })

  it('按月归档页 / 两次读取之间下线了：404', async () => {
    givenMonths(NOVEMBER)
    givenPosts([])
    await expectNotFound({ month: '2026-11' })
  })
})

describe('浏览页的分页与读取失败', () => {
  it.each(FAILURES)('月份读不到（%s）：提示与重试，不是 404，也不列文章', async (_, answer) => {
    listMonthsMock.mockResolvedValue(answer as never)
    // An API from before archives ignores `month` and answers with every article.
    givenPosts([post('a', '别的文章')])
    await renderArchive({ month: '2026-11', page: '2' })

    expect(h1()).toHaveTextContent(/^归档$/)
    expect(screen.getByText(UNREADABLE)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '重试' })).toHaveAttribute(
      'href',
      '/archive?month=2026-11&page=2',
    )
    expect(screen.queryByText('别的文章')).not.toBeInTheDocument()
    expect(screen.queryByText('还没有文章')).not.toBeInTheDocument()
    expect(listPostsMock).not.toHaveBeenCalled()
    expect(await tab({ month: '2026-11' })).toBe('归档 · curryxu')
  })

  it('月份读不到：重试指向当前地址', async () => {
    listMonthsMock.mockResolvedValue({ error: new TypeError('fetch failed') } as never)
    await renderArchive()

    expect(screen.getByRole('link', { name: '重试' })).toHaveAttribute('href', '/archive')
  })

  it('文章读不到：月份列表与月份照常，重试指向当前页', async () => {
    givenMonths(DECEMBER)
    listPostsMock.mockResolvedValue({ error: new TypeError('fetch failed') } as never)
    await renderArchive({ page: '2' })

    expect(h2()).toHaveTextContent('2026 年 12 月')
    expect(current()).toHaveLength(1)
    expect(screen.getByText(UNREADABLE)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '重试' })).toHaveAttribute('href', '/archive?page=2')
  })

  it('第二页：页码加在月份后', async () => {
    givenMonths({ month: '2026-12', count: 21 })
    givenPosts([post('a', '甲')], 21, 2)
    await renderArchive({ page: '2' })

    expect(listPostsMock).toHaveBeenCalledWith(
      expect.objectContaining({ query: { month: '2026-12', page: 2 } }),
    )
    expect(screen.getByRole('link', { name: '上一页' })).toHaveAttribute(
      'href',
      '/archive?month=2026-12&page=1',
    )
    expect(screen.getByRole('link', { name: '下一页' })).toHaveAttribute(
      'href',
      '/archive?month=2026-12&page=3',
    )
  })

  it.each([['3'], ['0'], ['abc'], [['1', '2']], ['100000000000000000000000']])(
    '页码不对：page=%j 是 404',
    async (page) => {
      givenMonths(DECEMBER)
      givenPosts([], 11)
      await expectNotFound({ month: '2026-12', page })
    },
  )
})

describe('浏览页的语言与标题', () => {
  it('英文界面：界面文字与月份名是英文，文章保持中文；换语言后跟着换', async () => {
    givenRequest('en-US')
    givenMonths(DECEMBER, NOVEMBER)
    givenPosts([post('a', '甲')], 11)
    const page = await open()
    render(
      <LanguageProvider initialLang="en">
        <SwitchToChinese />
        {page}
      </LanguageProvider>,
    )

    expect(h1()).toHaveTextContent('Archive')
    expect(h2()).toHaveTextContent('December 2026')
    const months = screen.getAllByRole('list')[0]!
    const rows = () =>
      within(months)
        .getAllByRole('listitem')
        .map((row) => row.textContent)
    expect(rows()).toEqual(['December 2026 11 posts', 'November 2026 1 post'])
    expect(screen.getByRole('heading', { level: 3, name: '甲' })).toHaveAttribute('lang', 'zh-CN')
    expect(document.title).toBe('Archive · curryxu')
    expect(await tab()).toBe('Archive · curryxu')

    fireEvent.click(screen.getByRole('button', { name: 'to zh' }))

    expect(h2()).toHaveTextContent('2026 年 12 月')
    expect(rows()).toEqual(['2026 年 12 月 11 篇', '2026 年 11 月 1 篇'])
    expect(document.title).toBe('归档 · curryxu')
  })

  it('英文界面没有文章', async () => {
    givenMonths()
    render(<LanguageProvider initialLang="en">{await open()}</LanguageProvider>)

    expect(screen.getByText('No posts yet')).toBeInTheDocument()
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
  it('内容保持原文并标明语言 / 各处列表中英混排：归档页', async () => {
    givenMonths({ month: '2026-12', count: 3 })
    givenPosts(mixed())
    await renderArchive()

    expectEachInItsOwnLanguage(3)
  })
})

describe('归档页的简介与规范地址', () => {
  const metadata = (search: Search = {}) =>
    generateMetadata({ searchParams: Promise.resolve(search) })
  const SITE = 'https://blog.curryxu.com'

  beforeEach(() => vi.stubEnv('PUBLIC_SITE_URL', undefined))
  afterEach(() => vi.unstubAllEnvs())

  it.each([
    ['zh-CN', 'zh_CN', '归档'],
    ['en-US', 'en_US', 'Archive'],
  ])('分享卡片字段 / 归档页 %s：website、界面语言、默认图', async (lang, locale, title) => {
    givenRequest(lang)
    givenMonths(DECEMBER)
    givenPosts([post('a', '甲')])
    const result = await metadata()

    expect(result.openGraph).toMatchObject({
      type: 'website',
      locale,
      title,
      url: `${SITE}/archive`,
      images: [{ url: `${SITE}/og-default.png`, width: 1200, height: 630 }],
    })
    expect(result.twitter).toEqual({ card: 'summary_large_image' })
  })

  it.each<[Search, string]>([
    [{}, `${SITE}/archive`],
    [{ page: '1' }, `${SITE}/archive`],
    [{ page: '2' }, `${SITE}/archive?page=2`],
    [{ month: '2026-12' }, `${SITE}/archive?month=2026-12`],
    [{ month: '2026-12', page: '1' }, `${SITE}/archive?month=2026-12`],
    [{ month: '2026-12', page: '2' }, `${SITE}/archive?month=2026-12&page=2`],
  ])('规范地址与收录 / 各类页面的 canonical：归档 %j', async (search, canonical) => {
    givenMonths(DECEMBER)
    givenPosts([post('a', '甲')], 11)
    const result = await metadata(search)

    expect(result.alternates?.canonical).toBe(canonical)
    expect(result.alternates?.types).toEqual({ 'application/atom+xml': `${SITE}/feed.xml` })
    expect(result.robots).toBeUndefined()
  })

  it.each([
    ['zh-CN', '按月份浏览博客文章。'],
    ['en-US', 'Browse blog posts by month.'],
  ])('页面标题与简介 / 固定文案随界面语言：归档页 %s', async (lang, description) => {
    givenRequest(lang)
    givenMonths()

    expect((await metadata()).description).toBe(description)
  })

  it.each(['zh-CN', 'en-US'])('页面标题与简介 / 说明里不写是谁的博客：归档页 %s', async (lang) => {
    givenRequest(lang)
    givenMonths(DECEMBER)
    givenPosts([post('a', '甲')])
    const result = await metadata()

    expect(result.openGraph?.description).toBe(result.description)
    expect(result.description).not.toMatch(/curry/i)
  })

  it.each([['abc'], ['3']])(
    '规范地址与收录 / 打不开的分页没有 canonical：page=%s',
    async (page) => {
      givenMonths(DECEMBER)
      givenPosts([], 11)

      expect((await metadata({ page })).alternates?.canonical).toBeUndefined()
    },
  )

  it.each(['months', 'posts'])(
    '规范地址与收录 / 读取失败时不收录；分享卡片字段 / 读取失败时不给分享字段：%s 读不到时没有 canonical 与 og 字段，也不声明 noindex',
    async (failing) => {
      const failure = { error: new TypeError('fetch failed') } as never
      givenMonths(DECEMBER)
      if (failing === 'months') listMonthsMock.mockResolvedValue(failure)
      listPostsMock.mockResolvedValue(failure)
      const result = await metadata()

      expect(result.alternates?.canonical).toBeUndefined()
      expect(result.openGraph).toBeUndefined()
      expect(result.robots).toBeUndefined()
    },
  )
})
