import { act, render, screen, within } from '@testing-library/react'
import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  countPostView,
  getAuthor,
  getPost,
  getPostLikes,
  getPostStats,
  relatedPosts,
} from '@/lib/api-client'
import { LanguageProvider } from '@/lib/i18n/LanguageProvider'
import { proxy } from '@/proxy'
import PostPage, { generateMetadata, viewport } from './page'

vi.mock('@/lib/api-client', () => ({
  getPost: vi.fn(),
  relatedPosts: vi.fn(),
  getPostStats: vi.fn(),
  countPostView: vi.fn(),
  getPostLikes: vi.fn(),
  getAuthor: vi.fn(),
}))
const sent = vi.hoisted(() => ({ language: 'zh-CN' }))
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => new Headers({ 'accept-language': sent.language }),
}))
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  usePathname: () => '/posts/a/',
}))

const props = (query: Record<string, string | string[]> = {}) => ({
  params: Promise.resolve({ slug: 'a' }),
  searchParams: Promise.resolve(query),
})

function apiAnswers(status: number | undefined, data?: object): void {
  vi.mocked(getPost).mockResolvedValue({
    data,
    response: status === undefined ? undefined : new Response(null, { status }),
  } as never)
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
  vi.mocked(getPost).mockReset()
  vi.mocked(relatedPosts)
    .mockReset()
    .mockResolvedValue({ data: { items: [] } } as never)
  vi.mocked(getPostStats)
    .mockReset()
    .mockResolvedValue({ data: { views: 1234 } } as never)
  vi.mocked(countPostView).mockReset()
  // Switched off, as by default.
  vi.mocked(getPostLikes)
    .mockReset()
    .mockResolvedValue({ response: new Response(null, { status: 404 }) } as never)
  vi.mocked(getAuthor)
    .mockReset()
    .mockResolvedValue({ data: { bio: '' } } as never)
})

afterEach(() => vi.restoreAllMocks())

describe('文章读取失败', () => {
  it.each([
    [{}, '/posts/a/'],
    [{ from: 'x' }, '/posts/a/?from=x'],
    [{ tag: ['1', '2'], q: '甲 &' }, '/posts/a/?tag=1&tag=2&q=%E7%94%B2+%26'],
  ])('文章读取失败 / 接口不可用：「重试」指向当前地址 %j', async (query, href) => {
    apiAnswers(undefined)
    render(await PostPage(props(query)))

    expect(screen.getByText('文章暂时读不出来，请稍后重试')).toBeTruthy()
    expect(screen.getByRole('link', { name: '重试' }).getAttribute('href')).toBe(href)
  })

  it('英文界面的文字 / 读取失败：英文提示与「Try again」', async () => {
    apiAnswers(undefined)
    captureLog()
    render(<LanguageProvider initialLang="en">{await PostPage(props())}</LanguageProvider>)

    expect(screen.getByText('This can’t be loaded right now. Please try again later.')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Try again' }).getAttribute('href')).toBe('/posts/a/')
  })

  it('文章读取失败 / 地址检查通过后页面读取失败：有提示与「重试」，不被收录', async () => {
    const answer = (status: number, data?: object) =>
      ({ data, response: new Response(null, { status }) }) as never
    vi.mocked(getPost)
      .mockResolvedValueOnce(answer(200, { title: '乙' }))
      .mockResolvedValue(answer(500))

    const passed = await proxy(new NextRequest('http://blog.example.test/posts/a/'))
    expect(passed.headers.get('x-middleware-next')).toBe('1')

    expect((await generateMetadata(props())).robots).toMatchObject({ index: false })
    render(await PostPage(props()))
    expect(screen.getByText('文章暂时读不出来，请稍后重试')).toBeTruthy()
    expect(screen.getByRole('link', { name: '重试' }).getAttribute('href')).toBe('/posts/a/')
  })
})

describe('文章页标题区', () => {
  it('文章页标题区 / 浏览器标题含文章标题', async () => {
    apiAnswers(200, { title: '乙' })

    const metadata = await generateMetadata(props())
    expect(metadata.title).toContain('乙')
    expect(metadata.robots).toBeUndefined()
    expect(getPost).toHaveBeenCalledWith(
      expect.objectContaining({ path: { slug: 'a' }, redirect: 'manual', cache: 'no-store' }),
    )
  })

  it('文章页标题区 / 读不到数据时沿用站点标题', async () => {
    apiAnswers(undefined)

    expect((await generateMetadata(props())).title).toBeUndefined()
  })
})

/** The page renders an async component, which only a server can; this one is awaited here. */
async function articleTree(slug = 'a') {
  const page = await PostPage({ ...props(), params: Promise.resolve({ slug }) })
  const [data, article] = page.props.children as React.ReactElement[]
  const type = article!.type as (props: unknown) => Promise<React.ReactElement>
  return (
    <>
      {data}
      {await type(article!.props)}
    </>
  )
}

async function openArticle() {
  return render(await articleTree())
}

const jsonLd = (container: HTMLElement) =>
  container.querySelectorAll('script[type="application/ld+json"]')

describe('文章页版面', () => {
  it('文章页版面 / 没有刘海的手机与别的页面：文章页声明内容可以伸到屏幕边缘', () => {
    expect(viewport).toEqual({ viewportFit: 'cover' })
  })
})

describe('文章页的相关文章', () => {
  const POST = {
    slug: 'a',
    title: '甲',
    publishedAt: '2026-12-20T04:00:00Z',
    updatedAt: '2026-12-20T04:00:00Z',
    readingMinutes: 3,
    author: null,
    views: 1234,
    bodyMarkdown: '正文在这里',
    previous: { slug: 'older', title: '更早的一篇' },
    next: null,
  }
  const RELATED = ['b', 'c', 'd'].map((slug) => ({
    slug,
    title: `示例 ${slug}`,
    publishedAt: '2026-12-10T04:00:00Z',
  }))

  it('相关文章 / 相似的排在前面：在正文之后、上一篇与下一篇之前', async () => {
    apiAnswers(200, POST)
    vi.mocked(relatedPosts).mockResolvedValue({ data: { items: RELATED } } as never)
    const timeout = vi.spyOn(AbortSignal, 'timeout')
    await openArticle()

    const section = screen.getByRole('region', { name: '相关文章' })
    expect(within(section).getAllByRole('link')).toHaveLength(3)
    const { DOCUMENT_POSITION_FOLLOWING: FOLLOWING } = Node
    const body = screen.getByText('正文在这里')
    const nav = screen.getByRole('navigation', { name: '上一篇与下一篇' })
    expect(body.compareDocumentPosition(section) & FOLLOWING).toBeTruthy()
    expect(section.compareDocumentPosition(nav) & FOLLOWING).toBeTruthy()

    expect(relatedPosts).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ path: { slug: 'a' }, cache: 'no-store' }),
    )
    const { signal } = vi.mocked(relatedPosts).mock.calls[0]![0]
    const second = timeout.mock.calls.findIndex(([ms]) => ms === 1000)
    expect(signal).toBe(timeout.mock.results[second]!.value)
  })

  it('相关文章的更新与缺省 / 只有两篇：没有「相关文章」', async () => {
    apiAnswers(200, POST)
    await openArticle()

    expect(screen.getByText('正文在这里')).toBeInTheDocument()
    expect(screen.queryByText('相关文章')).toBeNull()
  })

  it('文章页显示阅读量 / 显示阅读量：在标题下，正文之前', async () => {
    apiAnswers(200, POST)
    const { container } = await openArticle()

    const views = screen.getByText('阅读 1,234')
    expect(container.querySelector('header')).toContainElement(views)
    const { DOCUMENT_POSITION_FOLLOWING: FOLLOWING } = Node
    expect(views.compareDocumentPosition(screen.getByText('正文在这里')) & FOLLOWING).toBeTruthy()
  })

  it('文章页显示阅读量 / 换到另一篇时不沿用上一篇的数字', async () => {
    apiAnswers(200, POST)
    const page = await openArticle()

    apiAnswers(200, { ...POST, slug: 'b', views: 7 })
    page.rerender(await articleTree('b'))

    expect(screen.getByText('阅读 7')).toBeInTheDocument()
    expect(screen.queryByText('阅读 1,234')).toBeNull()
  })

  it('文章页互动栏 / 互动栏在正文之前，点赞数在 HTML 里', async () => {
    apiAnswers(200, { ...POST, likes: 46 })
    const { container } = await openArticle()

    const group = screen.getByRole('group', { name: '互动' })
    expect(container.querySelector('article')!.firstElementChild).toBe(group)
    expect(within(group).getByRole('button', { name: '点赞 46' })).toBeInTheDocument()
    expect(within(group).getAllByRole('button')).toHaveLength(3)
  })

  it.each([
    ['开关关着或读不出来', { likes: null }],
    ['旧接口没有这个字段', { likes: undefined }],
  ])('文章页互动栏 / 只有分享：%s', async (_, data) => {
    apiAnswers(200, { ...POST, ...data })
    await openArticle()

    const buttons = within(screen.getByRole('group', { name: '互动' })).getAllByRole('button')
    expect(buttons).toHaveLength(1)
    expect(buttons[0]).toHaveAccessibleName('分享')
  })

  it('停留后计一次阅读 / 只抓取页面：阅读量在 HTML 里，服务端渲染不读也不计', async () => {
    apiAnswers(200, POST)
    const html = renderToStaticMarkup(await articleTree())

    expect(html).toContain('正文在这里')
    expect(html).toContain('阅读 1,234')
    expect(getPostStats).not.toHaveBeenCalled()
    expect(countPostView).not.toHaveBeenCalled()
  })

  it.each([
    ['开关关着或读不出来', { views: null }],
    ['旧接口没有这个字段', { views: undefined }],
  ])('文章页显示阅读量 / 计数读取失败：%s 时没有阅读数字，不计数', async (_, data) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    apiAnswers(200, { ...POST, ...data })
    const { container } = await openArticle()
    await act(() => vi.advanceTimersByTimeAsync(6000))
    vi.useRealTimers()

    expect(screen.getByText('正文在这里')).toBeInTheDocument()
    expect(container.querySelector('header')).not.toHaveTextContent('阅读 ')
    // The only icons left are the reading time's clock and those of the action buttons.
    const icons = [...container.querySelectorAll('svg:not([class*="clock"])')]
    expect(icons.filter((icon) => !icon.closest('[role="group"]'))).toEqual([])
    expect(countPostView).not.toHaveBeenCalled()
  })

  it.each([
    ['500', { error: {}, response: new Response(null, { status: 500 }) }, 500],
    ['超时', { error: new DOMException('late', 'TimeoutError') }, 'DOMException'],
  ])(
    '相关文章的更新与缺省 / 读取失败：%s 时正文与上下篇照常，记一条日志',
    async (_, answer, reason) => {
      apiAnswers(200, POST)
      vi.mocked(relatedPosts).mockResolvedValue(answer as never)
      const logged = captureLog()
      await openArticle()

      expect(screen.getByText('正文在这里')).toBeInTheDocument()
      expect(screen.getByRole('link', { name: '更早的一篇' })).toBeInTheDocument()
      expect(screen.queryByText('相关文章')).toBeNull()
      expectOneWarning(logged, { page: 'related', reason, slug: 'a' })
    },
  )

  it('文章读取失败 / 文章与相关文章都读不到时只记文章那一条', async () => {
    apiAnswers(500)
    vi.mocked(relatedPosts).mockResolvedValue({ error: new TypeError('x') } as never)
    const logged = captureLog()
    await PostPage(props())

    expectOneWarning(logged, { page: 'article', reason: 500, slug: 'a' })
  })
})

describe('文章读取失败的日志', () => {
  const answer = (value: object) => vi.mocked(getPost).mockResolvedValue(value as never)

  it.each([
    [{ error: { detail: 'body-secret' }, response: new Response(null, { status: 500 }) }, 500],
    [{ error: new TypeError('message-secret') }, 'TypeError'],
  ])('文章读取失败 / 文章页读取失败时记一条 warn %#', async (value, reason) => {
    answer(value)
    const logged = captureLog()
    await generateMetadata(props({ from: 'query-secret' }))
    render(await PostPage(props({ from: 'query-secret' })))

    expectOneWarning(logged, { page: 'article', reason, slug: 'a' })
  })

  it('文章读取失败 / 没通过校验的 slug 不进日志', async () => {
    answer({ response: new Response(null, { status: 500 }) })
    const logged = captureLog()
    await PostPage({ ...props(), params: Promise.resolve({ slug: 'Secret_Slug' }) })

    expectOneWarning(logged, { page: 'article', reason: 500 })
  })

  it('文章读取失败 / 404 不记日志', async () => {
    answer({ response: new Response(null, { status: 404 }) })
    const logged = captureLog()
    await expect(PostPage(props())).rejects.toThrow()

    expect(logged).toEqual([])
  })
})

describe('文章页的简介与规范地址', () => {
  beforeEach(() => vi.stubEnv('PUBLIC_SITE_URL', undefined))
  afterEach(() => vi.unstubAllEnvs())

  it('页面标题与简介 / 文章页的标题与简介；canonical 是接口给的地址', async () => {
    const url = 'https://blog.curryxu.com/posts/hello/'
    const publishedAt = '2026-12-01T08:00:00Z'
    const updatedAt = '2026-12-02T08:00:00Z'
    apiAnswers(200, { title: '第一篇', summary: '这是摘要', url, publishedAt, updatedAt })

    expect(await generateMetadata(props({ from: 'x' }))).toEqual({
      title: '第一篇',
      description: '这是摘要',
      alternates: {
        canonical: url,
        types: { 'application/atom+xml': 'https://blog.curryxu.com/feed.xml' },
      },
      openGraph: {
        title: '第一篇',
        description: '这是摘要',
        url,
        siteName: 'curryxu',
        type: 'article',
        locale: 'zh_CN',
        images: [
          {
            url: 'https://blog.curryxu.com/og-default.png',
            width: 1200,
            height: 630,
            alt: 'curryxu',
          },
        ],
        publishedTime: publishedAt,
        modifiedTime: updatedAt,
      },
      twitter: { card: 'summary_large_image' },
    })
  })

  it.each([
    ['zh', 'zh_CN'],
    ['en', 'en_US'],
    [undefined, 'zh_CN'],
    ['fr', 'zh_CN'],
  ])('分享卡片字段 / 语言取值：文章语言 %s', async (language, locale) => {
    apiAnswers(200, { title: '第一篇', language })

    expect((await generateMetadata(props())).openGraph).toMatchObject({ locale })
  })

  it.each([404, 500, undefined])(
    '规范地址与收录 / 读不到文章（%s）：noindex 且没有 canonical',
    async (status) => {
      apiAnswers(status)

      expect(await generateMetadata(props())).toEqual({ robots: { index: false } })
    },
  )
})

describe('文章页的分享图与结构化数据', () => {
  beforeEach(() => vi.stubEnv('PUBLIC_SITE_URL', undefined))
  afterEach(() => vi.unstubAllEnvs())

  const path = `/media/${'a'.repeat(32)}-1200x800.jpg`
  const POST = {
    slug: 'a',
    title: '</script><b>x</b>',
    summary: '这是摘要',
    url: 'https://blog.curryxu.com/posts/a/',
    language: 'zh',
    publishedAt: '2026-12-01T08:00:00Z',
    updatedAt: '2026-12-02T08:00:00Z',
    readingMinutes: 1,
    author: null,
    bodyMarkdown: `![示意图](${path})`,
    previous: null,
    next: null,
  }
  const image = `https://blog.curryxu.com${path}`

  it('分享图的选择 / 取第一张合格的图：og:image 是正文里的图', async () => {
    apiAnswers(200, POST)

    expect((await generateMetadata(props())).openGraph).toMatchObject({
      images: [{ url: image, width: 1200, height: 800, alt: '示意图' }],
    })
  })

  it('文章结构化数据 / 标题含标记字符：一段 JSON-LD，没有多出的元素', async () => {
    apiAnswers(200, POST)
    const { container } = await openArticle()

    expect(jsonLd(container)).toHaveLength(1)
    const json = jsonLd(container)[0]!.textContent!
    expect(json).not.toContain('<')
    expect(JSON.parse(json)).toMatchObject({
      headline: POST.title,
      image,
      mainEntityOfPage: POST.url,
    })
    expect(container.querySelector('b')).toBeNull()
  })

  const authorOf = async (data: object) => {
    apiAnswers(200, { ...POST, ...data })
    const { container } = await openArticle()
    expect(jsonLd(container)).toHaveLength(1)
    expect(container.querySelector('b')).toBeNull()
    return JSON.parse(jsonLd(container)[0]!.textContent!) as { author?: object }
  }

  it('文章结构化数据 / 字段取值：author 是笔名与作者主页', async () => {
    const { author } = await authorOf({ author: { name: 'curry', handle: 'curry' } })

    expect(author).toEqual({
      '@type': 'Person',
      name: 'curry',
      url: 'https://blog.curryxu.com/authors/curry/',
    })
  })

  it('文章结构化数据 / 笔名含标记字符：没有多出的元素，author.name 与笔名相同', async () => {
    const name = `</script>&"'😀`
    const { author } = await authorOf({ author: { name, handle: 'linyi' } })

    expect(author).toMatchObject({ name })
    expect(document.querySelectorAll('script:not([type="application/ld+json"])')).toHaveLength(0)
  })

  it('文章结构化数据 / 归属账号没有资料：没有 author 字段', async () => {
    expect(await authorOf({ author: null, unsigned: true })).not.toHaveProperty('author')
  })

  it('文章结构化数据 / 开关关闭：author 恰是名为 curry 的 Person', async () => {
    expect((await authorOf({ author: null })).author).toEqual({ '@type': 'Person', name: 'curry' })
  })

  it.each([500, undefined])('文章结构化数据 / 读不到文章（%s）时不输出', async (status) => {
    apiAnswers(status)
    captureLog()
    const { container } = render(await PostPage(props()))

    expect(jsonLd(container)).toHaveLength(0)
  })
})

type Script = { dangerouslySetInnerHTML: { __html: string } }

describe('匿名文章的署名', () => {
  const data = {
    slug: 'a',
    title: '第一篇',
    summary: '摘要',
    bodyMarkdown: '正文',
    url: 'https://blog.curryxu.com/posts/a/',
    language: 'zh',
    publishedAt: '2026-12-01T08:00:00Z',
    updatedAt: '2026-12-01T08:00:00Z',
    readingMinutes: 1,
    tags: [],
    previous: null,
    next: null,
    author: { name: '已注销的作者', handle: null, departed: true },
  }

  it.each([
    ['zh-CN', '已注销的作者'],
    ['en-US', 'Former author'],
  ])('匿名文章的署名 / 各处署名：界面语言 %s 的结构化数据', async (language, name) => {
    sent.language = language
    apiAnswers(200, data)
    // The article below the script is a server component of its own: only the data is read.
    const page = (await PostPage(props())) as ReactElement<{ children: ReactElement<Script>[] }>
    const script = page.props.children[0]!.props.dangerouslySetInnerHTML.__html

    expect(JSON.parse(script).author.name).toBe(name)
  })
})
