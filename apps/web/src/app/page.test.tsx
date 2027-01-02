import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { cookies, headers } from 'next/headers'
import { renderToString } from 'react-dom/server'
import { getOpenWriting, listPosts } from '@/lib/api-client'
import { LanguageProvider, useI18n } from '@/lib/i18n/LanguageProvider'
import type { Lang } from '@/lib/i18n/lang'
import HomePage, { generateMetadata } from './page'

vi.mock('@/lib/api-client', () => ({ getOpenWriting: vi.fn(), listPosts: vi.fn() }))
vi.mock('next/headers', () => ({ cookies: vi.fn(), headers: vi.fn() }))
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  usePathname: () => '/',
}))

const listPostsMock = vi.mocked(listPosts)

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
    author: null as { name: string; handle: string | null; departed: boolean } | null,
    language,
  }
}

function givenPosts(items: ReturnType<typeof post>[], total = items.length, page = 1) {
  listPostsMock.mockResolvedValue({ data: { items, page, pageSize: 10, total } } as never)
}

async function renderHome(page?: string) {
  return render(await HomePage({ searchParams: Promise.resolve(page ? { page } : {}) }))
}

function givenRequest(acceptLanguage: string | null) {
  vi.mocked(cookies).mockResolvedValue({ get: () => undefined } as never)
  vi.mocked(headers).mockResolvedValue({ get: () => acceptLanguage } as never)
}

function SwitchTo({ lang }: { lang: Lang }) {
  const { setLang } = useI18n()
  return <button onClick={() => setLang(lang)}>to {lang}</button>
}

async function renderEnglish(page?: string) {
  const home = await HomePage({ searchParams: Promise.resolve(page ? { page } : {}) })
  return render(
    <LanguageProvider initialLang="en">
      <SwitchTo lang="zh" />
      {home}
    </LanguageProvider>,
  )
}

const INTRO = /这是 curry 的个人博客|这里记录技术思考与学习笔记|personal blog|Notes on technology/

/** The links of the category navigation, as text and address. */
const navLinks = (name = '分类') =>
  within(screen.getByRole('navigation', { name }))
    .getAllByRole('link')
    .map((link) => [link.textContent, link.getAttribute('href')])

/** The list card is the only section on the home page. */
function listCard(container: HTMLElement) {
  return within(container.querySelector('section')!)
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

function expectOneWarning(logged: string[], fields: object): void {
  expect(logged).toHaveLength(1)
  const { time, ...line } = JSON.parse(logged[0]!) as Record<string, unknown>
  expect(time).toEqual(expect.any(String))
  // Exactly these fields, so nothing else of the request or the answer can be in it.
  expect(line).toEqual({ level: 'warn', event: 'read-failed', ...fields })
  expect(logged[0]).not.toMatch(/secret/)
}

const openWritingMock = vi.mocked(getOpenWriting)

/** What the API says about open writing: 404 is its answer while it is switched off. */
function givenOpenWriting(status: 200 | 404 | 500 | undefined) {
  openWritingMock.mockResolvedValue(
    (status === 200
      ? { data: { guidelinesVersion: '2027-01-01' }, response: new Response(null, { status }) }
      : status === undefined
        ? { error: new TypeError('fetch failed') }
        : { error: {}, response: new Response(null, { status }) }) as never,
  )
}

beforeEach(() => {
  listPostsMock.mockReset()
  openWritingMock.mockReset()
  givenOpenWriting(404)
  givenRequest('zh-CN')
  document.title = ''
})

afterEach(() => vi.restoreAllMocks())

describe('首页最新文章列表', () => {
  it('首页最新文章列表 / 按发布时间倒序：每项有标题链接与摘要', async () => {
    givenPosts([post('newer', '较新的一篇'), post('older', '较早的一篇')])
    const { container } = await renderHome()

    const items = listCard(container).getAllByRole('listitem')
    expect(items).toHaveLength(2)

    const links = within(items[0]!).getAllByRole('link')
    expect(links).toHaveLength(1)
    expect(links[0]).toHaveTextContent('较新的一篇')
    expect(links[0]).toHaveAttribute('href', '/posts/newer/')
    expect(items[0]).toHaveTextContent('较新的一篇的摘要')
    expect(items[0]!.querySelector('time')).toBeNull()
    expect(items[0]).not.toHaveTextContent('分钟读完')
    expect(items[1]).toHaveTextContent('较早的一篇')
  })

  it('首页最新文章列表 / 署名链接：笔名链到作者主页，不翻译、不设语言', async () => {
    givenPosts([
      { ...post('a', '甲', 'en'), author: { name: '林一', handle: 'linyi', departed: false } },
    ])
    const { container } = await renderEnglish()

    const item = listCard(container).getByRole('listitem')
    expect(within(item).getAllByRole('link')).toHaveLength(2)
    const byline = within(item).getByRole('link', { name: '林一' })
    expect(byline).toHaveAttribute('href', '/authors/linyi/')
    expect(byline).not.toHaveAttribute('lang')
    expect(byline.parentElement).not.toHaveTextContent(/2026-12-27|min read/)
  })

  it.each([
    ['开关关闭或账号没有资料', null],
    ['旧接口的回应没有 author', undefined],
  ])('首页最新文章列表 / 没有资料的归属：%s时只有标题链接', async (_, author) => {
    givenPosts([{ ...post('a', '甲'), author: author as null }])
    const { container } = await renderHome()

    const item = listCard(container).getByRole('listitem')
    expect(within(item).getAllByRole('link')).toHaveLength(1)
    expect(item.querySelector('time')).toBeNull()
    expect(item.querySelector('p')!.nextElementSibling).toBeNull()
  })
})

describe('列表每项的内容', () => {
  const curry = { name: 'curry', handle: 'curry', departed: false }
  const tagHref = (name: string) => `/tags?${new URLSearchParams({ name })}`

  /** What follows the summary of each item; null when nothing does. */
  const rows = (container: HTMLElement) =>
    listCard(container)
      .getAllByRole('listitem')
      .map((item) => item.querySelector('p')!.nextElementSibling)

  it('列表每项的内容 / 都开着：署名、两个数字，标签链接依作者顺序', async () => {
    givenPosts([
      { ...post('a', '甲', 'en'), author: curry, views: 1204, likes: 46, tags: ['软件', '树莓派'] },
    ])
    const { container } = await renderHome()

    const item = listCard(container).getByRole('listitem')
    expect(within(item).getByRole('link', { name: 'curry' })).toHaveAttribute(
      'href',
      '/authors/curry/',
    )
    expect(within(item).getByText('1.2k')).toBeInTheDocument()
    expect(within(item).getByText('46')).toBeInTheDocument()
    expect(within(item).getByText('阅读 1,204')).toBeInTheDocument()
    expect(within(item).getByText('点赞 46')).toBeInTheDocument()
    const links = within(item).getAllByRole('link').slice(2)
    expect(links.map((link) => link.textContent)).toEqual(['软件', '树莓派'])
    for (const link of links) {
      expect(link).toHaveAttribute('href', tagHref(link.textContent!))
      expect(link).toHaveAttribute('lang', 'zh-CN')
    }
    expect(item.querySelector('time')).toBeNull()
    expect(item).not.toHaveTextContent('分钟读完')
    // Spacing separates the items of the row, and the tags are not a list inside the list.
    expect(item).not.toHaveTextContent('·')
    expect(within(item).queryByRole('list')).toBeNull()
    expect(listCard(container).getAllByRole('listitem')).toHaveLength(1)
  })

  it('列表每项的内容 / 都关着：有标签的只有标签，没标签的摘要后什么都没有', async () => {
    givenPosts([{ ...post('a', '甲'), tags: ['软件'] }, post('b', '乙')])
    const { container } = await renderHome()

    const [tagged, bare] = rows(container)
    expect(tagged!.textContent).toBe('软件')
    expect(tagged!.children).toHaveLength(1)
    expect(bare).toBeNull()
    expect(listCard(container).queryByText('0')).toBeNull()
    expect(container.querySelector('section svg')).toBeNull()
  })

  it('列表每项的内容 / 只开作者资料：有署名，没有数字、图标和空位', async () => {
    givenPosts([
      { ...post('a', '甲'), author: curry, tags: ['软件'] },
      { ...post('b', '乙'), author: curry },
    ])
    const { container } = await renderHome()

    const [tagged, bare] = rows(container)
    // The byline and, where there are some, the tags: no box is left for a number.
    expect([...tagged!.children].map((child) => child.textContent)).toEqual(['curry', '软件'])
    expect([...bare!.children].map((child) => child.textContent)).toEqual(['curry'])
    expect(listCard(container).queryByText('0')).toBeNull()
    expect(container.querySelector('section svg')).toBeNull()
  })

  it('列表每项的内容 / 真的是 0：显示两个 0', async () => {
    givenPosts([{ ...post('a', '甲'), views: 0, likes: 0 }])
    const { container } = await renderHome()

    expect(listCard(container).getAllByText('0')).toHaveLength(2)
  })

  it('列表每项的内容 / 旧接口的回应没有标签和数字：照常渲染，什么数字都没有', async () => {
    const old = { ...post('a', '甲'), tags: undefined, views: undefined, likes: undefined }
    givenPosts([old as never])
    const { container } = await renderHome()

    expect(listCard(container).getByRole('link', { name: '甲' })).toBeInTheDocument()
    expect(rows(container)).toEqual([null])
    expect(container.querySelector('section svg')).toBeNull()
  })

  it('列表每项的内容 / 带符号的标签名写进地址时转义', async () => {
    givenPosts([{ ...post('a', '甲'), tags: ['C# & .NET'] }])
    await renderHome()

    expect(screen.getByRole('link', { name: 'C# & .NET' })).toHaveAttribute(
      'href',
      '/tags?name=C%23+%26+.NET',
    )
  })
})

describe('匿名文章的署名', () => {
  const former = { name: '已注销的作者', handle: null, departed: true }

  it.each([
    ['zh', '已注销的作者'],
    ['en', 'Former author'],
  ] as const)('匿名文章的署名 / 各处署名：%s 列表写「%s」，没有链接', async (lang, name) => {
    givenPosts([{ ...post('a', '甲'), author: former }])
    const home = await HomePage({ searchParams: Promise.resolve({}) })
    const { container } = render(<LanguageProvider initialLang={lang}>{home}</LanguageProvider>)

    const byline = listCard(container).getByText(name, { exact: false })
    expect(byline.textContent).toBe(name)
    expect(container.querySelector('a[href^="/authors/null"]')).toBeNull()
    expect(listCard(container).queryByRole('link', { name })).toBeNull()
  })
})

describe('首页的浏览器标签标题', () => {
  const tab = async (page?: string) =>
    (await generateMetadata({ searchParams: Promise.resolve(page ? { page } : {}) })).title

  it('首页的浏览器标签标题 / 首页与分页：标题是「博客 · curryxu」', async () => {
    givenPosts([post('a', '甲')], 11)
    expect(await tab()).toBe('博客 · curryxu')
    expect(await tab('2')).toBe('博客 · curryxu')
  })

  it.each(['3', '999', 'abc', '0'])(
    '首页的浏览器标签标题 / 打不开的分页地址：?page=%s 不设自己的标题',
    async (page) => {
      givenPosts([], 11)
      expect(await tab(page)).toBeUndefined()
    },
  )
})

describe('英文界面的首页', () => {
  const tab = async (page?: string) =>
    (await generateMetadata({ searchParams: Promise.resolve(page ? { page } : {}) })).title

  it('英文界面的文字 / 首页：标题、列表、分页与标签标题，没有介绍', async () => {
    givenPosts([{ ...post('a', '甲'), views: 1204, likes: 46 }], 11)
    const { container } = await renderEnglish()

    expect(screen.getByRole('heading', { level: 1, name: 'Blog' })).toBeInTheDocument()
    expect(screen.queryByText(INTRO)).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'Latest posts' })).toBeInTheDocument()
    expect(listCard(container).getByText('1,204 views')).toBeInTheDocument()
    expect(listCard(container).getByText('46 likes')).toBeInTheDocument()
    const pager = within(screen.getByRole('navigation', { name: 'Pagination' }))
    expect(pager.getByText('Page 1')).toBeInTheDocument()
    expect(pager.getByRole('link', { name: 'Next' })).toBeInTheDocument()
    expect(document.title).toBe('Blog · curryxu')
  })

  it('英文界面的文字 / 首页：第 2 页有「Previous」', async () => {
    givenPosts([post('k', '甲')], 11, 2)
    await renderEnglish('2')

    expect(screen.getByRole('link', { name: 'Previous' })).toBeInTheDocument()
    expect(screen.getByText('Page 2')).toBeInTheDocument()
  })

  it('英文界面的文字 / 没有文章', async () => {
    givenPosts([], 0)
    await renderEnglish()

    expect(screen.getByText('No posts yet')).toBeInTheDocument()
  })

  it('英文界面的文字 / 读取失败', async () => {
    listPostsMock.mockResolvedValue({ error: new TypeError('fetch failed') } as never)
    captureLog()
    await renderEnglish()

    expect(
      screen.getByText('This can’t be loaded right now. Please try again later.'),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Try again' })).toHaveAttribute('href', '/')
  })

  it('内容保持原文并标明语言：标题与摘要是 zh-CN，换语言只换界面文字与标签', async () => {
    givenPosts([post('a', '甲')])
    const { container } = await renderEnglish()

    const title = screen.getByRole('heading', { level: 3, name: '甲' })
    const summary = screen.getByText('甲的摘要')
    expect(title).toHaveAttribute('lang', 'zh-CN')
    expect(summary).toHaveAttribute('lang', 'zh-CN')
    expect(listCard(container).getByRole('listitem')).not.toHaveAttribute('lang')

    fireEvent.click(screen.getByRole('button', { name: 'to zh' }))

    expect(screen.getByRole('heading', { level: 2, name: '最新文章' })).toBeInTheDocument()
    expect(title).toHaveTextContent('甲')
    expect(summary).toHaveAttribute('lang', 'zh-CN')
    expect(document.title).toBe('博客 · curryxu')
  })

  it('首页的浏览器标签标题 / 英文请求的标题是「Blog · curryxu」', async () => {
    givenRequest('en-US')
    givenPosts([post('a', '甲')], 11)
    expect(await tab()).toBe('Blog · curryxu')
    expect(await tab('2')).toBe('Blog · curryxu')
  })

  it.each(['3', 'abc'])(
    '首页的浏览器标签标题 / 英文下打不开的分页地址：?page=%s 不设自己的标题',
    async (page) => {
      givenRequest('en-US')
      givenPosts([], 11)
      expect(await tab(page)).toBeUndefined()
    },
  )
})

describe('首页最新文章列表 / 没有介绍', () => {
  it.each(['zh', 'en'] as const)(
    '首页最新文章列表 / 没有介绍：%s 页面上没有介绍文字',
    async (lang) => {
      givenPosts([post('a', '甲')])
      const home = await HomePage({ searchParams: Promise.resolve({}) })
      render(<LanguageProvider initialLang={lang}>{home}</LanguageProvider>)

      expect(screen.queryByText(INTRO)).not.toBeInTheDocument()
    },
  )
})

describe('分类导航', () => {
  it('分类导航 / 还没有的功能不出现：整个首页没有排行榜、最热、喜欢', async () => {
    givenPosts([post('a', '甲')])
    await renderHome()

    expect(screen.queryByText(/排行榜|最热|喜欢/)).not.toBeInTheDocument()
  })

  const rankingLink = () =>
    within(screen.getByRole('navigation', { name: '分类' })).queryByRole('link', {
      name: '排行榜',
    })

  it('分类导航 / 中文界面：阅读量开着时有「排行榜」', async () => {
    givenSorted([post('a', '甲')], ['latest', 'views'])
    await openAt({})

    expect(rankingLink()).toHaveAttribute('href', '/ranking')
  })

  it.each([
    [
      '接口不提供 views',
      { data: { items: [], page: 1, pageSize: 10, total: 0, sorts: ['latest'] } },
    ],
    ['旧接口没有 sorts', { data: { items: [], page: 1, pageSize: 10, total: 0 } }],
    ['列表读不到', { error: new TypeError('fetch failed') }],
  ])('分类导航 / 阅读量关着：%s时没有「排行榜」', async (_, answer) => {
    listPostsMock.mockResolvedValue(answer as never)
    captureLog()
    await openAt({})

    expect(rankingLink()).not.toBeInTheDocument()
  })
})

describe('首页版式', () => {
  it('首页版式 / 阅读顺序不随版式改变：h1、搜索框、分类导航、列表卡片', async () => {
    givenPosts([post('a', '甲')])
    await renderHome()

    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)

    const h1 = screen.getByRole('heading', { level: 1, name: '博客' })
    const search = h1.nextElementSibling!
    expect(search).toBe(screen.getByRole('search'))
    const categories = h1.parentElement!.nextElementSibling!
    expect(categories).toBe(screen.getByRole('navigation', { name: '分类' }))
    const list = categories.nextElementSibling!
    expect(list.tagName).toBe('SECTION')
    expect(list.nextElementSibling).toBeNull()
    expect(
      within(list as HTMLElement).getByRole('heading', { level: 2, name: '最新文章' }),
    ).toBeInTheDocument()
  })
})

describe('首页的搜索入口', () => {
  it('搜索入口与表单 / 从首页搜索并后退：标题旁有空的搜索框，读不到文章时也在', async () => {
    listPostsMock.mockResolvedValue({ error: new TypeError('fetch failed') } as never)
    captureLog()
    await renderHome()

    const form = screen.getByRole('search')
    expect(form).toHaveAttribute('action', '/search')
    expect(within(form).getByRole('searchbox', { name: '搜索文章' })).toHaveValue('')
  })

  it('搜索界面的语言与可访问性 / 英文界面：首页的搜索框是「Search posts」', async () => {
    givenPosts([post('a', '甲')])
    await renderEnglish()

    expect(screen.getByRole('searchbox', { name: 'Search posts' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Search' })).toBeInTheDocument()
  })
})

describe('首页分页', () => {
  it('首页分页 / 第二页：第 1 页只有「下一页」', async () => {
    givenPosts([post('a', '甲')], 11)
    await renderHome()

    expect(screen.getByRole('link', { name: '下一页' })).toHaveAttribute('href', '/?page=2')
    expect(screen.queryByRole('link', { name: '上一页' })).not.toBeInTheDocument()
    expect(screen.getByText('第 1 页')).toBeInTheDocument()
  })

  it('首页分页 / 第二页：第 2 页只有「上一页」，按页码取数', async () => {
    givenPosts([post('k', '最早的一篇')], 11, 2)
    await renderHome('2')

    expect(listPostsMock).toHaveBeenCalledWith(expect.objectContaining({ query: { page: 2 } }))
    expect(screen.getByRole('link', { name: '上一页' })).toHaveAttribute('href', '/?page=1')
    expect(screen.queryByRole('link', { name: '下一页' })).not.toBeInTheDocument()
    expect(screen.getByText('第 2 页')).toBeInTheDocument()
  })
})

describe('空状态与读取失败', () => {
  it('空状态与读取失败 / 没有文章：列表卡片里显示提示，没有分页', async () => {
    givenPosts([], 0)
    const { container } = await renderHome()

    expect(listCard(container).getByText('还没有文章')).toBeInTheDocument()
    expect(listCard(container).queryByRole('listitem')).not.toBeInTheDocument()
    // Nothing to page through, and no entry links of the card's own.
    expect(listCard(container).queryByRole('link')).not.toBeInTheDocument()
  })

  it('空状态与读取失败 / 文章数据读不到：列表卡片里有提示与「重试」', async () => {
    listPostsMock.mockResolvedValue({ error: new TypeError('fetch failed') } as never)
    const { container } = await renderHome()

    expect(screen.getByRole('heading', { level: 1, name: '博客' })).toBeInTheDocument()
    expect(screen.queryByText(INTRO)).not.toBeInTheDocument()
    expect(navLinks()).toHaveLength(12)
    expect(listCard(container).getByText('文章暂时读不出来，请稍后重试')).toBeInTheDocument()
    expect(listCard(container).getByRole('link', { name: '重试' })).toHaveAttribute('href', '/')
  })
})

describe('空状态与读取失败的日志', () => {
  it.each([
    [{ error: { detail: 'body-secret' }, response: new Response(null, { status: 500 }) }, 500],
    [{ error: new TypeError('message-secret') }, 'TypeError'],
  ])('空状态与读取失败 / 列表读取失败时记一条 warn %#', async (answer, reason) => {
    listPostsMock.mockResolvedValue(answer as never)
    const logged = captureLog()
    await renderHome()

    expectOneWarning(logged, { page: 'home', reason })
  })

  it('空状态与读取失败 / 读到列表时不记日志', async () => {
    givenPosts([post('a', '甲')])
    const logged = captureLog()
    await renderHome()

    expect(logged).toEqual([])
  })
})

describe('首页入口', () => {
  const givenFailure = () => {
    listPostsMock.mockResolvedValue({ error: new TypeError('fetch failed') } as never)
    captureLog()
  }

  it.each([
    ['有文章', () => givenPosts([post('a', '甲')])],
    ['没有文章', () => givenPosts([], 0)],
    ['读取失败', givenFailure],
  ])('首页入口 / %s：分类导航末两项是「全部标签」与「归档」', async (_, given) => {
    given()
    await renderHome()

    expect(navLinks().slice(-2)).toEqual([
      ['全部标签', '/tags'],
      ['归档', '/archive'],
    ])
  })

  it('首页入口 / 英文界面：All tags 与 Archive', async () => {
    givenPosts([post('a', '甲')])
    await renderEnglish()

    expect(navLinks('Categories').slice(-2)).toEqual([
      ['All tags', '/tags'],
      ['Archive', '/archive'],
    ])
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
  it('内容保持原文并标明语言 / 旧后端的回应没有语言：列表标 zh-CN', async () => {
    givenPosts(mixed().map((each) => ({ ...each, language: undefined }) as never))
    await renderHome()

    for (const title of ['甲', '乙', '丙']) {
      expect(screen.getByRole('heading', { level: 3, name: title })).toHaveAttribute(
        'lang',
        'zh-CN',
      )
      expect(screen.getByText(`${title}的摘要`)).toHaveAttribute('lang', 'zh-CN')
    }
  })

  it('内容保持原文并标明语言 / 各处列表中英混排：首页', async () => {
    givenPosts(mixed())
    await renderHome()

    expectEachInItsOwnLanguage(3)
  })
})

describe('首页的简介与规范地址', () => {
  const metadata = (page?: string) =>
    generateMetadata({ searchParams: Promise.resolve(page ? { page } : {}) })

  beforeEach(() => vi.stubEnv('PUBLIC_SITE_URL', undefined))
  afterEach(() => vi.unstubAllEnvs())

  it.each([
    [undefined, 'https://blog.curryxu.com/'],
    ['1', 'https://blog.curryxu.com/'],
    ['2', 'https://blog.curryxu.com/?page=2'],
  ])('规范地址与收录 / 各类页面的 canonical：首页 page=%s', async (page, canonical) => {
    givenPosts([post('a', '甲')], 11)
    const result = await metadata(page)

    expect(result.alternates?.canonical).toBe(canonical)
    expect(result.alternates?.types).toEqual({
      'application/atom+xml': 'https://blog.curryxu.com/feed.xml',
    })
    expect(result.robots).toBeUndefined()
  })

  it.each([
    ['zh-CN', '读 AI、软件、硬件、具身智能、开发工具、项目管理、职场、商业和生活方面的文章。'],
    [
      'en-US',
      'Posts on AI, software, hardware, embodied AI, developer tools, project management, careers, business and life.',
    ],
  ])('页面标题与简介 / 固定文案随界面语言：首页 %s', async (lang, description) => {
    givenRequest(lang)
    givenPosts([post('a', '甲')])

    expect((await metadata()).description).toBe(description)
  })

  it.each(['zh-CN', 'en-US'])('页面标题与简介 / 说明里不写是谁的博客：首页 %s', async (lang) => {
    givenRequest(lang)
    givenPosts([post('a', '甲')], 11)

    for (const page of [undefined, '2']) {
      const result = await metadata(page)
      expect(result.openGraph?.description).toBe(result.description)
      expect(result.description).not.toMatch(/curry/i)
    }
  })

  it('页面标题与简介 / 固定文案随界面语言：列表读不出来时说明照给', async () => {
    listPostsMock.mockResolvedValue({ error: new TypeError('fetch failed') } as never)
    captureLog()

    expect((await metadata()).description).toBe(
      '读 AI、软件、硬件、具身智能、开发工具、项目管理、职场、商业和生活方面的文章。',
    )
  })

  it.each(['abc', '3'])('规范地址与收录 / 打不开的分页没有 canonical：page=%s', async (page) => {
    givenPosts([], 11)

    expect((await metadata(page)).alternates?.canonical).toBeUndefined()
  })

  it.each([
    ['zh-CN', 'zh_CN', '博客'],
    ['en-US', 'en_US', 'Blog'],
  ])('分享卡片字段 / 语言取值：首页 %s', async (lang, locale, title) => {
    givenRequest(lang)
    givenPosts([post('a', '甲', 'en')])
    const result = await metadata()

    expect(result.openGraph).toMatchObject({
      type: 'website',
      locale,
      title,
      url: 'https://blog.curryxu.com/',
      siteName: 'curryxu',
      images: [{ url: 'https://blog.curryxu.com/og-default.png', width: 1200, height: 630 }],
    })
    expect(result.twitter).toEqual({ card: 'summary_large_image' })
  })

  it('规范地址与收录 / 读取失败时不收录；分享卡片字段 / 读取失败时不给分享字段：首页没有 canonical 与 og 字段，也不声明 noindex', async () => {
    listPostsMock.mockResolvedValue({ error: new TypeError('fetch failed') } as never)
    captureLog()
    const result = await metadata()

    expect(result.alternates?.canonical).toBeUndefined()
    expect(result.openGraph).toBeUndefined()
    expect(result.robots).toBeUndefined()
    expect(result.title).toBe('博客 · curryxu')
  })
})

describe('首页的写文章入口', () => {
  const entries = () => screen.queryAllByRole('link', { name: '写文章' })

  it('开启时：服务端画出的首页就有一个「写文章」，指向 /write', async () => {
    givenPosts([post('a', '甲')])
    givenOpenWriting(200)
    const html = renderToString(await HomePage({ searchParams: Promise.resolve({}) }))

    const page = new DOMParser().parseFromString(html, 'text/html')
    expect([...page.querySelectorAll('a[href="/write"]')].map((a) => a.textContent)).toEqual([
      '写文章',
    ])
  })

  it('关闭时：首页没有指向 /write 的链接，不记日志', async () => {
    givenPosts([post('a', '甲')])
    const logged = captureLog()
    const { container } = await renderHome()

    expect(openWritingMock).toHaveBeenCalledTimes(1)
    expect(entries()).toHaveLength(0)
    expect(container.querySelector('a[href="/write"]')).toBeNull()
    expect(logged).toEqual([])
  })

  it.each([
    [500, 500],
    [undefined, 'TypeError'],
  ] as const)(
    '读不出开关时（%s）：照常显示首页，没有「写文章」，记一条 warn',
    async (status, reason) => {
      givenPosts([post('a', '甲')])
      givenOpenWriting(status)
      const logged = captureLog()
      await renderHome()

      expect(screen.getByRole('link', { name: '甲' })).toBeInTheDocument()
      expect(entries()).toHaveLength(0)
      expectOneWarning(logged, { page: 'home', reason })
    },
  )
})

const ON = ['latest', 'likes', 'views']

function givenSorted(
  items: ReturnType<typeof post>[],
  sorts: string[] | undefined,
  total = items.length,
  page = 1,
) {
  listPostsMock.mockResolvedValue({ data: { items, page, pageSize: 10, total, sorts } } as never)
}

type Query = { page?: string; sort?: string | string[] }

const openAt = async (searchParams: Query) =>
  render(await HomePage({ searchParams: Promise.resolve(searchParams) }))

const metadataAt = (searchParams: Query) =>
  generateMetadata({ searchParams: Promise.resolve(searchParams) })

async function englishAt(searchParams: Query) {
  const home = await HomePage({ searchParams: Promise.resolve(searchParams) })
  return render(
    <LanguageProvider initialLang="en">
      <SwitchTo lang="zh" />
      {home}
    </LanguageProvider>,
  )
}

const tabs = (name = '排序') =>
  within(screen.getByRole('navigation', { name }))
    .getAllByRole('link')
    .map((link) => [link.textContent, link.getAttribute('href'), link.getAttribute('aria-current')])

const notFound = { digest: expect.stringContaining('404') }
// The class of the CSS module that leaves a heading to screen readers only.
const SR_ONLY = /srOnly/

describe('最新与最热页签', () => {
  beforeEach(() => vi.stubEnv('PUBLIC_SITE_URL', undefined))
  afterEach(() => vi.unstubAllEnvs())

  it('最新与最热页签 / 关着：没有页签，二级标题「最新文章」可见', async () => {
    givenSorted([post('a', '甲')], ['latest'])
    await openAt({})

    expect(screen.queryByRole('navigation', { name: '排序' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: '最热' })).not.toBeInTheDocument()
    const heading = screen.getByRole('heading', { level: 2, name: '最新文章' })
    expect(heading.className).not.toMatch(SR_ONLY)
  })

  it.each([
    ['接口回 404', { error: { status: 404 }, response: new Response(null, { status: 404 }) }],
    ['旧接口没有 sorts', { data: { items: [], page: 1, pageSize: 10, total: 0 } }],
    [
      '接口只提供 latest',
      { data: { items: [], page: 1, pageSize: 10, total: 0, sorts: ['latest'] } },
    ],
  ])('最新与最热页签 / 关着：/?sort=hot 在%s时是 404', async (_, answer) => {
    listPostsMock.mockResolvedValue(answer as never)
    const logged = captureLog()

    await expect(openAt({ sort: 'hot' })).rejects.toMatchObject(notFound)
    expect(await metadataAt({ sort: 'hot' })).toEqual({})
    expect(logged).toEqual([])
  })

  it.each([
    [{ sort: 'hot' }, 'https://blog.curryxu.com/?sort=hot'],
    [{ sort: 'hot', page: '1' }, 'https://blog.curryxu.com/?sort=hot'],
    [{ sort: 'hot', page: '2' }, 'https://blog.curryxu.com/?sort=hot&page=2'],
  ])('最新与最热页签 / 每份列表一个地址：%j 的 canonical', async (query, canonical) => {
    givenSorted([post('a', '甲')], ON, 11)
    const result = await metadataAt(query)

    expect(result.alternates?.canonical).toBe(canonical)
    expect(result.openGraph?.url).toBe(canonical)
    expect(result.robots).toBeUndefined()
  })

  it.each(['latest', 'x', '', ['hot', 'hot']])(
    '最新与最热页签 / 每份列表一个地址：sort=%j 是 404，不问接口',
    async (sort) => {
      givenSorted([post('a', '甲')], ON)

      await expect(openAt({ sort })).rejects.toMatchObject(notFound)
      expect((await metadataAt({ sort })).alternates).toBeUndefined()
      expect(listPostsMock).not.toHaveBeenCalled()
    },
  )

  it('最新与最热页签 / 每份列表一个地址：最热按点赞数问接口', async () => {
    givenSorted([post('k', '甲')], ON, 11, 2)
    await openAt({ sort: 'hot', page: '2' })

    expect(listPostsMock).toHaveBeenCalledWith(
      expect.objectContaining({ query: { page: 2, sort: 'likes' } }),
    )
  })

  it.each([
    [{}, ['page', null], '/?page=2'],
    [{ sort: 'hot' }, [null, 'page'], '/?sort=hot&page=2'],
  ] as const)(
    '最新与最热页签：首页 %j 的页签、当前项与翻页',
    async (query, [latest, hot], next) => {
      givenSorted([post('a', '甲')], ON, 11)
      const { container } = await openAt(query)

      expect(tabs()).toEqual([
        ['最新', '/', latest],
        ['最热', '/?sort=hot', hot],
      ])
      const name = latest ? '最新文章' : '最热文章'
      expect(screen.getByRole('heading', { level: 2, name }).className).toMatch(SR_ONLY)
      expect(screen.getByRole('link', { name: '下一页' })).toHaveAttribute('href', next)
      // The tabs are no list items: the list of posts stays the only list of the card.
      expect(listCard(container).getAllByRole('listitem')).toHaveLength(1)
    },
  )

  it('最新与最热页签：首页没有文章时页签照旧', async () => {
    givenSorted([], ON, 0)
    await openAt({ sort: 'hot' })

    expect(tabs()).toHaveLength(2)
    expect(screen.getByText('还没有文章')).toBeInTheDocument()
  })

  it('首页分页 / 超出范围：最热超出末页是 404', async () => {
    givenSorted([], ON, 11, 99)

    await expect(openAt({ sort: 'hot', page: '99' })).rejects.toMatchObject(notFound)
  })

  it.each([
    ['500', { error: { detail: 'x' }, response: new Response(null, { status: 500 }) }],
    ['无响应', { error: new TypeError('fetch failed') }],
  ])('空状态与读取失败 / 最热读取失败（%s）：200、没有页签、重试带当前地址', async (_, answer) => {
    listPostsMock.mockResolvedValue(answer as never)
    captureLog()
    await openAt({ sort: 'hot', page: '2' })

    expect(screen.queryByRole('navigation', { name: '排序' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: '重试' })).toHaveAttribute('href', '/?sort=hot&page=2')
    expect(screen.getByRole('heading', { level: 2, name: '最热文章' }).className).toMatch(SR_ONLY)
    const result = await metadataAt({ sort: 'hot', page: '2' })
    expect(result.alternates).toBeUndefined()
    expect(result.openGraph).toBeUndefined()
    expect(result.title).toBe('最热 · curryxu')
  })

  it.each([
    ['zh-CN', '最热 · curryxu', '最热'],
    ['en-US', 'Most liked · curryxu', 'Most liked'],
  ])(
    '排行榜与最热的元信息 / 规范地址与分享字段、英文的说明与分享标题：首页最热 %s',
    async (lang, title, ogTitle) => {
      givenRequest(lang)
      givenSorted([post('a', '甲')], ON, 11)
      const latest = await metadataAt({})
      const hot = await metadataAt({ sort: 'hot' })

      expect(hot.title).toBe(title)
      expect(hot.openGraph?.title).toBe(ogTitle)
      expect(hot.description).toBe(latest.description)
      expect(hot.openGraph?.description).toBe(latest.description)
      expect(hot.openGraph).toMatchObject({
        images: [{ url: 'https://blog.curryxu.com/og-default.png' }],
      })
    },
  )

  it('最新与最热页签 / 英文界面与标签标题：换语言时页签、标题与标签标题一起换', async () => {
    givenSorted([post('a', '甲')], ON)
    await englishAt({ sort: 'hot' })

    expect(tabs('Sort')).toEqual([
      ['Latest', '/', null],
      ['Most liked', '/?sort=hot', 'page'],
    ])
    expect(screen.getByRole('heading', { level: 2, name: 'Most liked posts' })).toBeInTheDocument()
    expect(document.title).toBe('Most liked · curryxu')

    fireEvent.click(screen.getByRole('button', { name: 'to zh' }))

    expect(tabs().map(([text]) => text)).toEqual(['最新', '最热'])
    expect(screen.getByRole('heading', { level: 2, name: '最热文章' })).toBeInTheDocument()
    expect(document.title).toBe('最热 · curryxu')
  })
})

describe('喜欢页签', () => {
  const given = (sorts: string[], following?: boolean) =>
    listPostsMock.mockResolvedValue({
      data: { items: [post('a', '甲')], page: 1, pageSize: 10, total: 1, sorts, following },
    } as never)

  const sortLinks = (name = '排序') =>
    screen.queryByRole('navigation', { name }) && navLinks(name).map(([text, href]) => [text, href])

  it('喜欢页签 / 三个都有：「最新」「最热」之后是「喜欢」，指向 /following', async () => {
    given(['latest', 'likes'], true)
    await openAt({})

    expect(sortLinks()).toEqual([
      ['最新', '/'],
      ['最热', '/?sort=hot'],
      ['喜欢', '/following'],
    ])
    expect(screen.getByRole('link', { name: '喜欢' })).not.toHaveAttribute('aria-current')
    expect(screen.getByRole('link', { name: '最新' })).toHaveAttribute('aria-current', 'page')
  })

  it('喜欢页签 / 只开关注：页签只有「最新」「喜欢」，二级标题只给读屏', async () => {
    given(['latest'], true)
    await openAt({})

    expect(sortLinks()).toEqual([
      ['最新', '/'],
      ['喜欢', '/following'],
    ])
    expect(screen.getByRole('heading', { level: 2, name: '最新文章' }).className).toMatch(SR_ONLY)
  })

  it.each([false, undefined])(
    '喜欢页签 / 接口给出开没开：following 为 %s 时没有「喜欢」，也没有空位',
    async (following) => {
      given(['latest', 'likes'], following)
      const { container } = await openAt({})

      expect(sortLinks()).toEqual([
        ['最新', '/'],
        ['最热', '/?sort=hot'],
      ])
      expect(container.querySelector('a[href="/following"]')).toBeNull()
    },
  )

  it('喜欢页签 / 英文界面：末尾是 Following', async () => {
    givenRequest('en-US')
    given(['latest', 'likes'], true)
    const home = await HomePage({ searchParams: Promise.resolve({}) })
    render(<LanguageProvider initialLang="en">{home}</LanguageProvider>)

    expect(sortLinks('Sort')).toEqual([
      ['Latest', '/'],
      ['Most liked', '/?sort=hot'],
      ['Following', '/following'],
    ])
  })
})
