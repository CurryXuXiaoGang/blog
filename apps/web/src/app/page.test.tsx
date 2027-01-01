import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { cookies, headers } from 'next/headers'
import { listAuthors, listPosts } from '@/lib/api-client'
import { LanguageProvider, useI18n } from '@/lib/i18n/LanguageProvider'
import type { Lang } from '@/lib/i18n/lang'
import HomePage, { generateMetadata } from './page'

vi.mock('@/lib/api-client', () => ({ listAuthors: vi.fn(), listPosts: vi.fn() }))
vi.mock('next/headers', () => ({ cookies: vi.fn(), headers: vi.fn() }))
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  usePathname: () => '/',
}))

const listPostsMock = vi.mocked(listPosts)
const listAuthorsMock = vi.mocked(listAuthors)

const author = (name: string, handle: string, postCount: number) => ({
  name,
  handle,
  postCount,
  bio: '',
})

function givenAuthors(...items: ReturnType<typeof author>[]) {
  listAuthorsMock.mockResolvedValue({ data: { items } } as never)
}

/** The switch off, which is how the site starts. */
function givenNoAuthors() {
  listAuthorsMock.mockResolvedValue({ response: new Response(null, { status: 404 }) } as never)
}

const authorCard = () =>
  screen.getByRole('heading', { level: 1 }).parentElement!.nextElementSibling as HTMLElement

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

beforeEach(() => {
  listPostsMock.mockReset()
  listAuthorsMock.mockReset()
  givenNoAuthors()
  givenRequest('zh-CN')
  document.title = ''
})

afterEach(() => vi.restoreAllMocks())

describe('首页最新文章列表', () => {
  it('首页最新文章列表 / 按发布时间倒序：每项有标题链接、摘要、日期与阅读时长', async () => {
    givenPosts([post('newer', '较新的一篇'), post('older', '较早的一篇')])
    await renderHome()

    const items = screen.getAllByRole('listitem')
    expect(items).toHaveLength(2)

    const links = within(items[0]!).getAllByRole('link')
    expect(links).toHaveLength(1)
    expect(links[0]).toHaveTextContent('较新的一篇')
    expect(links[0]).toHaveAttribute('href', '/posts/newer/')
    expect(items[0]).toHaveTextContent('较新的一篇的摘要')
    expect(items[0]).toHaveTextContent('2026-12-27')
    expect(items[0]).toHaveTextContent('约 6 分钟读完')
    expect(items[1]).toHaveTextContent('较早的一篇')
  })

  it('首页最新文章列表 / 署名链接：笔名链到作者主页，不翻译、不设语言', async () => {
    givenPosts([
      { ...post('a', '甲', 'en'), author: { name: '林一', handle: 'linyi', departed: false } },
    ])
    await renderEnglish()

    const item = screen.getByRole('listitem')
    expect(within(item).getAllByRole('link')).toHaveLength(2)
    const byline = within(item).getByRole('link', { name: '林一' })
    expect(byline).toHaveAttribute('href', '/authors/linyi/')
    expect(byline).not.toHaveAttribute('lang')
    expect(byline.parentElement).toHaveTextContent('林一 · 2026-12-27 · 6 min read')
  })

  it.each([
    ['开关关闭或账号没有资料', null],
    ['旧接口的回应没有 author', undefined],
  ])('首页最新文章列表 / 没有资料的归属：%s时元信息行与原来一样', async (_, author) => {
    givenPosts([{ ...post('a', '甲'), author: author as null }])
    await renderHome()

    const item = screen.getByRole('listitem')
    expect(within(item).getAllByRole('link')).toHaveLength(1)
    expect(within(item).getByText('2026-12-27').parentElement!.textContent).toBe(
      '2026-12-27 · 约 6 分钟读完',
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
    expect(byline.textContent!.startsWith(`${name} · 2026-12-27`)).toBe(true)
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

  it('英文界面的文字 / 首页：标题、简介、列表、分页与标签标题', async () => {
    givenPosts([{ ...post('a', '甲'), readingMinutes: 1 }], 11)
    await renderEnglish()

    expect(screen.getByRole('heading', { level: 1, name: 'Blog' })).toBeInTheDocument()
    expect(
      screen.getByText('curry’s personal blog, with notes on technology and things I’m learning.'),
    ).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'Latest posts' })).toBeInTheDocument()
    expect(screen.getByRole('listitem')).toHaveTextContent('2026-12-27 · 1 min read')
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
    await renderEnglish()

    const title = screen.getByRole('heading', { level: 3, name: '甲' })
    const summary = screen.getByText('甲的摘要')
    expect(title).toHaveAttribute('lang', 'zh-CN')
    expect(summary).toHaveAttribute('lang', 'zh-CN')
    expect(screen.getByRole('listitem')).not.toHaveAttribute('lang')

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

describe('首页版式', () => {
  it('首页版式 / 阅读顺序不随版式改变：h1、搜索框、作者卡片、列表卡片', async () => {
    givenPosts([post('a', '甲')])
    const { container } = await renderHome()

    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)

    const h1 = screen.getByRole('heading', { level: 1, name: '博客' })
    const search = h1.nextElementSibling!
    expect(search).toBe(screen.getByRole('search'))
    const author = h1.parentElement!.nextElementSibling!
    const list = author.nextElementSibling!
    expect(author.tagName).toBe('DIV')
    expect(list.tagName).toBe('SECTION')

    const name = within(author as HTMLElement).getByText('curry')
    expect(name.tagName).not.toBe('P')
    expect(container.querySelector('p')).toHaveTextContent(
      '这是 curry 的个人博客，记录技术思考与学习笔记。',
    )
    expect(author).toContainElement(container.querySelector('p'))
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
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument()
    // Only the two entry links: nothing to page through.
    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual(['标签', '归档'])
  })

  it('空状态与读取失败 / 文章数据读不到：列表卡片里有提示与「重试」', async () => {
    listPostsMock.mockResolvedValue({ error: new TypeError('fetch failed') } as never)
    const { container } = await renderHome()

    expect(screen.getByRole('heading', { level: 1, name: '博客' })).toBeInTheDocument()
    expect(screen.getByText('这是 curry 的个人博客，记录技术思考与学习笔记。')).toBeInTheDocument()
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
  ])('首页入口 / %s：标题行有「标签」与「归档」', async (_, given) => {
    given()
    const { container } = await renderHome()

    const row = screen.getByRole('heading', { level: 2, name: '最新文章' }).parentElement!
    expect(container.querySelector('section')).toContainElement(row)
    const links = within(row).getAllByRole('link')
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['标签', '/tags'],
      ['归档', '/archive'],
    ])
  })

  it('首页入口 / 英文界面：Tags 与 Archive', async () => {
    givenPosts([post('a', '甲')])
    await renderEnglish()

    expect(screen.getByRole('link', { name: 'Tags' })).toHaveAttribute('href', '/tags')
    expect(screen.getByRole('link', { name: 'Archive' })).toHaveAttribute('href', '/archive')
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

const INTRO = '这是 curry 的个人博客，记录技术思考与学习笔记。'

describe('首页作者列表', () => {
  it('首页作者列表 / 两位以上：新简介与「作者」列表，按接口顺序', async () => {
    givenPosts([post('a', '甲')])
    givenAuthors(author('curry', 'curry', 3), author('林一', 'linyi', 1))
    await renderHome()

    const card = within(authorCard())
    expect(card.getByRole('heading', { level: 2, name: '作者' })).toBeInTheDocument()
    expect(card.getByText('这里记录技术思考与学习笔记。')).toBeInTheDocument()
    expect(screen.queryByText(INTRO)).not.toBeInTheDocument()
    expect(card.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'curry3 篇',
      '林一1 篇',
    ])
    expect(card.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      '/authors/curry/',
      '/authors/linyi/',
    ])
  })

  it('首页作者列表 / 两位以上，英文界面：笔名不翻译', async () => {
    givenPosts([post('a', '甲')])
    givenAuthors(author('curry', 'curry', 3), author('林一', 'linyi', 1))
    await renderEnglish()

    const card = within(authorCard())
    expect(card.getByRole('heading', { level: 2, name: 'Authors' })).toBeInTheDocument()
    expect(card.getByText('Notes on technology and things I’m learning.')).toBeInTheDocument()
    expect(card.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'curry3 posts',
      '林一1 post',
    ])
  })

  it('首页作者列表 / 只有站长：现有卡片，名字链到主页，没有「作者」列表', async () => {
    givenPosts([post('a', '甲')])
    givenAuthors(author('curry', 'curry', 3))
    await renderHome()

    const card = within(authorCard())
    expect(card.getByRole('link', { name: 'curry' })).toHaveAttribute('href', '/authors/curry/')
    expect(card.getByText(INTRO)).toBeInTheDocument()
    expect(card.queryByRole('heading')).not.toBeInTheDocument()
    expect(card.queryByRole('list')).not.toBeInTheDocument()
  })

  it.each([
    ['开关关闭（404）', givenNoAuthors, false],
    [
      '接口 500',
      () =>
        listAuthorsMock.mockResolvedValue({
          response: new Response(null, { status: 500 }),
        } as never),
      true,
    ],
    ['超时', () => listAuthorsMock.mockResolvedValue({ error: new TypeError('x') } as never), true],
  ])('首页作者列表 / 作者列表读不出来：%s时卡片与今天一样', async (_, given, warns) => {
    givenPosts([post('a', '甲')])
    given()
    const logged = captureLog()
    await renderHome()

    expect(authorCard().textContent).toBe(`curry${INTRO}`)
    expect(within(authorCard()).queryByRole('link')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 3, name: '甲' })).toBeInTheDocument()
    expect(logged).toHaveLength(warns ? 1 : 0)
    expect(listAuthorsMock.mock.calls[0]![0]!.signal).toBeInstanceOf(AbortSignal)
  })
})
