import { render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getAuthor, type PostDetail } from '@/lib/api-client'
import { LanguageProvider } from '@/lib/i18n/LanguageProvider'
import { Article, ArticleView, renderMarkdown } from './index'

vi.mock('@/lib/api-client', () => ({ getAuthor: vi.fn() }))
vi.mock('next/navigation', () => ({ usePathname: vi.fn(() => '/posts/b/') }))

function post(overrides: Partial<PostDetail> = {}): PostDetail {
  return {
    slug: 'b',
    title: '乙',
    summary: '摘要',
    coverImageUrl: null,
    url: 'https://blog.curryxu.com/posts/b/',
    publishedAt: '2026-12-20T04:00:00Z',
    updatedAt: '2026-12-20T04:00:00Z',
    readingMinutes: 3,
    author: null,
    language: 'zh',
    bodyMarkdown: '正文',
    tags: [],
    views: null,
    likes: null,
    previous: null,
    next: null,
    ...overrides,
  }
}

const renderArticle = async (overrides: Partial<PostDetail> = {}) =>
  render(await Article({ post: post(overrides) }))

const headings = (n: number) =>
  Array.from({ length: n }, (_, i) => `## 第 ${i + 1} 节\n\n内容`).join('\n\n')

describe('文章页标题区', () => {
  it('文章页标题区 / 发布后修改过：发布与更新日期、阅读时长、唯一的一级标题', async () => {
    const { container } = await renderArticle({
      updatedAt: '2026-12-28T04:00:00Z',
      bodyMarkdown: '# 甲\n\n正文',
    })

    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('乙')
    const header = container.querySelector('header')!
    expect(header.textContent).toContain('发布 2026-12-20')
    expect(header.textContent).toContain('更新 2026-12-28')
    expect(header.textContent).toContain('约 3 分钟读完')
  })

  it('文章页标题区 / 当天内没有另一天的更新：上海时区同一天不显示「更新」', async () => {
    // 2026-12-19T17:00Z is already the 20th in Shanghai, the same day as the update.
    const { container } = await renderArticle({
      publishedAt: '2026-12-19T17:00:00Z',
      updatedAt: '2026-12-20T15:59:00Z',
    })

    const header = container.querySelector('header')!
    expect(header.textContent).toContain('发布 2026-12-20')
    expect(header.textContent).not.toContain('更新')
  })

  it('文章页标题区 / 发布后修改过：UTC 同一天但上海已是次日时显示「更新」', async () => {
    const { container } = await renderArticle({ updatedAt: '2026-12-20T17:00:00Z' })

    expect(container.querySelector('header')!.textContent).toContain('更新 2026-12-21')
  })
})

describe('文章页的标签', () => {
  const NAMES = ['示例', 'C# / 机器学习?']

  it('文章页的标签 / 点标签：按作者的顺序在日期下，链接到该标签的列表', async () => {
    const { container } = await renderArticle({ tags: NAMES })

    const list = within(container.querySelector('header')!).getByRole('list')
    expect(list.previousElementSibling!.textContent).toContain('发布 2026-12-20')
    const links = within(list).getAllByRole('link')
    expect(links.map((a) => a.textContent)).toEqual(NAMES)
    for (const [i, a] of links.entries()) {
      const url = new URL(a.getAttribute('href')!, 'https://blog.example')
      expect([url.pathname, url.searchParams.get('name'), url.hash]).toEqual([
        '/tags',
        NAMES[i],
        '',
      ])
      expect(langOf(a)).toBe('zh-CN')
    }
  })

  it('文章页的标签 / 没有标签：标题区没有列表', async () => {
    const { container } = await renderArticle()

    expect(container.querySelector('header ul')).toBeNull()
  })

  it('文章页的标签 / 旧接口的回应没有 tags：照常显示，没有列表', async () => {
    const old: Partial<PostDetail> = post()
    delete old.tags
    const { container } = render(await Article({ post: old as PostDetail }))

    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('乙')
    expect(container.querySelector('header ul')).toBeNull()
  })
})

describe('文章目录', () => {
  it('文章目录 / 宽屏与手机：二三级标题不少于 3 个时有两份目录，各项链接到标题', async () => {
    const { container } = await renderArticle({
      bodyMarkdown: '## 一\n\n### 二\n\n## 三',
    })

    const details = container.querySelector('details')!
    expect(details.open).toBe(false)
    expect(details.querySelector('summary')!.textContent).toBe('目录')
    const nav = screen.getByRole('navigation', { name: '目录' })
    for (const toc of [details, nav]) {
      const links = within(toc as HTMLElement).getAllByRole('link', { hidden: true })
      expect(links.map((a) => a.textContent)).toEqual(['一', '二', '三'])
      for (const a of links) {
        const id = decodeURIComponent(a.getAttribute('href')!.slice(1))
        expect(document.getElementById(id)?.textContent).toBe(a.textContent)
      }
    }
  })

  it('文章目录 / 宽屏与手机：右边那份在页面结构里排在正文之后、关于作者之前', () => {
    render(
      <ArticleView
        title="乙"
        publishedAt={null}
        updatedAt={null}
        readingMinutes={null}
        tags={[]}
        content={<p>正文</p>}
        toc={[1, 2, 3].map((n) => ({ id: `s${n}`, text: `第 ${n} 节`, depth: 2 as const }))}
        author={{ name: 'curry', handle: 'curry', bio: '' }}
      />,
    )

    const nav = screen.getByRole('navigation', { name: '目录' })
    expect(nav.previousElementSibling!.querySelector('[data-post-body]')).not.toBeNull()
    expect(nav.nextElementSibling).toBe(screen.getByRole('region', { name: '关于作者' }))
  })

  it('文章目录 / 标题不足：只有 2 个时没有目录', async () => {
    const { container } = await renderArticle({ bodyMarkdown: headings(2) })

    expect(container.querySelector('details')).toBeNull()
    expect(screen.queryByRole('navigation', { name: '目录' })).toBeNull()
    expect(screen.queryByText('目录')).toBeNull()
  })
})

describe('上一篇与下一篇', () => {
  it('上一篇与下一篇 / 中间一篇', async () => {
    await renderArticle({
      previous: { slug: 'a', title: '甲', language: 'zh' as const },
      next: { slug: 'c', title: '丙', language: 'zh' as const },
    })

    expect(screen.getByRole('link', { name: '甲' }).getAttribute('href')).toBe('/posts/a/')
    expect(screen.getByRole('link', { name: '丙' }).getAttribute('href')).toBe('/posts/c/')
    const nav = screen.getByRole('navigation', { name: '上一篇与下一篇' })
    expect(nav.textContent).toBe('上一篇甲下一篇丙')
  })

  it('上一篇与下一篇 / 最新一篇：两端显示文案且没有链接', async () => {
    await renderArticle()

    const nav = screen.getByRole('navigation', { name: '上一篇与下一篇' })
    expect(within(nav).getByText('没有更早的文章了')).toBeTruthy()
    expect(within(nav).getByText('没有更新的文章了')).toBeTruthy()
    expect(within(nav).queryByRole('link')).toBeNull()
  })
})

/** The language of the nearest element that names one; the provider names it on <html>. */
const langOf = (el: Element) => el.closest('[lang]')?.getAttribute('lang')

const renderEnglish = async (overrides: Partial<PostDetail> = {}) =>
  render(
    <LanguageProvider initialLang="en">
      {await Article({ post: post(overrides) })}
    </LanguageProvider>,
  )

describe('英文界面的文章页', () => {
  it('英文界面的文字 / 文章页：发布信息、目录与上下篇', async () => {
    const { container } = await renderEnglish({
      updatedAt: '2026-12-28T04:00:00Z',
      bodyMarkdown: headings(3),
    })

    const header = container.querySelector('header')!
    expect(header.querySelector('p')!.textContent).toBe(
      'Published 2026-12-20 · Updated 2026-12-28 · 3 min read',
    )
    expect(container.querySelector('summary')!.textContent).toBe('Contents')
    const toc = screen.getByRole('navigation', { name: 'Contents' })
    expect(toc.querySelector('p')!.textContent).toBe('Contents')
    const nav = screen.getByRole('navigation', { name: 'Previous and next posts' })
    expect(nav.textContent).toBe('Previous postNo earlier postsNext postNo newer posts')
  })

  it('内容保持原文并标明语言 / 英文界面看中文文章', async () => {
    const { container } = await renderEnglish({
      bodyMarkdown: headings(3),
      previous: { slug: 'a', title: '甲', language: 'zh' as const },
      next: { slug: 'c', title: '丙', language: 'zh' as const },
    })

    const content = [
      screen.getByRole('heading', { level: 1 }),
      container.querySelector('[data-post-body]')!,
      ...[...container.querySelectorAll('a[href^="#"]')],
      screen.getByRole('link', { name: '甲' }),
      screen.getByRole('link', { name: '丙' }),
    ]
    expect(content).toHaveLength(10)
    for (const el of content) expect(langOf(el), el.textContent!).toBe('zh-CN')

    const nav = screen.getByRole('navigation', { name: 'Previous and next posts' })
    const interfaceText = [
      container.querySelector('header p')!,
      container.querySelector('summary')!,
      screen.getByRole('navigation', { name: 'Contents' }),
      screen.getByRole('navigation', { name: 'Contents' }).querySelector('p')!,
      nav,
      within(nav).getByText('Previous post'),
      within(nav).getByText('Next post'),
    ]
    for (const el of interfaceText) expect(langOf(el), el.textContent!).toBe('en')
  })

  it('预览用作者的界面语言 / 英文预览：控件跟界面语言，正文不变', async () => {
    const { usePathname } = await import('next/navigation')
    vi.mocked(usePathname).mockReturnValueOnce('/write/edit')
    const { content } = await renderMarkdown('```bash\nexit 0\n```\n\n- [x] 做了')
    const { container } = render(
      <LanguageProvider initialLang="en">
        <ArticleView
          title="乙"
          publishedAt="2026-12-20T04:00:00Z"
          updatedAt={null}
          readingMinutes={3}
          tags={[]}
          content={content}
          toc={[1, 2, 3].map((n) => ({ id: `s${n}`, text: `第 ${n} 节`, depth: 2 as const }))}
        />
      </LanguageProvider>,
    )

    expect(container.querySelector('header p')!.textContent).toBe(
      'Published 2026-12-20 · 3 min read',
    )
    expect(screen.getByRole('navigation', { name: 'Contents' })).toBeTruthy()
    expect(container.querySelector('summary')!.textContent).toBe('Contents')
    expect(screen.getByRole('button', { name: 'Copy' }).lang).toBe('en')
    expect(screen.getByRole('group', { name: 'Code, bash' })).toBeTruthy()
    expect(screen.getByRole('checkbox', { name: 'Completed' })).toBeTruthy()
    expect(
      screen.getByRole('checkbox', { name: 'Completed' }).closest('li')!.textContent,
    ).toContain('做了')
  })
})

describe('按文章语言标注的文章页', () => {
  const BODY = [
    headings(3),
    '```bash\nexit 0\n```',
    '| a |\n| - |\n| 1 |',
    '![a tree](/x.png)',
  ].join('\n\n')

  it('内容保持原文并标明语言 / 中文界面看英文文章', async () => {
    const { container } = render(
      <LanguageProvider initialLang="zh">
        {await Article({ post: post({ language: 'en', tags: ['示例'], bodyMarkdown: BODY }) })}
      </LanguageProvider>,
    )

    const content = [
      screen.getByRole('heading', { level: 1 }),
      container.querySelector('[data-post-body]')!,
      container.querySelector('pre code')!,
      container.querySelector('table')!,
      screen.getByRole('img', { name: 'a tree' }),
      ...container.querySelectorAll('a[href^="#"]'),
    ]
    // Five elements, and three entries in each of the two tables of contents.
    expect(content).toHaveLength(11)
    for (const el of content) expect(langOf(el), el.outerHTML).toBe('en')

    expect(langOf(screen.getByRole('link', { name: '示例' }))).toBe('zh-CN')
    expect(screen.getByRole('button', { name: '复制' }).lang).toBe('zh-CN')
    expect(document.documentElement.lang).toBe('zh-CN')
  })

  it('内容保持原文并标明语言 / 各处列表中英混排：英文文章的上一篇与下一篇各按指向的那篇', async () => {
    await renderArticle({
      language: 'en',
      previous: { slug: 'a', title: '甲', language: 'zh' },
      next: { slug: 'c', title: '丙', language: 'zh' },
    })

    for (const name of ['甲', '丙']) {
      expect(screen.getByRole('link', { name }).lang).toBe('zh-CN')
    }
  })

  it('内容保持原文并标明语言 / 上一篇与下一篇是英文：标题是 en', async () => {
    await renderArticle({
      previous: { slug: 'a', title: 'First', language: 'en' },
      next: { slug: 'c', title: 'Third', language: 'en' },
    })

    for (const name of ['First', 'Third']) {
      expect(screen.getByRole('link', { name }).lang).toBe('en')
    }
  })

  it('内容保持原文并标明语言 / 旧后端的回应没有语言：上一篇与下一篇标 zh-CN', async () => {
    await renderArticle({
      previous: { slug: 'a', title: '甲' } as never,
      next: { slug: 'c', title: '丙' } as never,
    })

    for (const name of ['甲', '丙']) {
      expect(screen.getByRole('link', { name }).lang).toBe('zh-CN')
    }
  })

  it('公开接口给出文章语言 / 没发布的改动看不到：文章页按接口给的已发布语言标注', async () => {
    // The public API answers with the published version, still Chinese.
    const { container } = await renderArticle({ language: 'zh', bodyMarkdown: BODY })

    expect(langOf(container.querySelector('[data-post-body]')!)).toBe('zh-CN')
    expect(langOf(container.querySelector('pre code')!)).toBe('zh-CN')
  })
})

describe('文章页署名', () => {
  const author = { name: '林一', handle: 'linyi', departed: false }

  function givenProfile(bio: string) {
    vi.mocked(getAuthor).mockResolvedValue({ data: { ...author, bio, postCount: 1 } } as never)
  }

  const about = () => screen.getByRole('region', { name: '关于作者' })

  beforeEach(() => vi.mocked(getAuthor).mockReset())
  afterEach(() => vi.restoreAllMocks())

  it('文章页署名 / 署名与关于作者：标题下与正文后各有链接，简介在相关文章之前', async () => {
    givenProfile('写一点方法和工具')
    const { container } = render(
      await Article({ post: post({ author }), related: <p>相关在这里</p> }),
    )

    const header = container.querySelector('header')!
    expect(header.querySelector('p')!.textContent).toBe('林一 · 发布 2026-12-20 · 约 3 分钟读完')
    const byline = within(header).getByRole('link', { name: '林一' })
    expect(byline.getAttribute('href')).toBe('/authors/linyi/')
    expect(byline.hasAttribute('lang')).toBe(false)
    expect(within(about()).getByRole('link', { name: '林一' }).getAttribute('href')).toBe(
      '/authors/linyi/',
    )
    expect(about().textContent).toBe('关于作者林一写一点方法和工具')

    const { DOCUMENT_POSITION_FOLLOWING: FOLLOWING } = Node
    expect(screen.getByText('正文').compareDocumentPosition(about()) & FOLLOWING).toBeTruthy()
    expect(about().compareDocumentPosition(screen.getByText('相关在这里')) & FOLLOWING).toBeTruthy()

    expect(getAuthor).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ path: { handle: 'linyi' }, cache: 'no-store' }),
    )
  })

  it('文章页署名 / 简介为空或没有资料：简介为空时「关于作者」只有笔名', async () => {
    givenProfile('')
    await renderArticle({ author })

    expect(about().textContent).toBe('关于作者林一')
    expect(about().querySelectorAll('p')).toHaveLength(1)
  })

  it.each([
    ['开关关闭或账号没有资料', null],
    ['旧接口的回应没有 author', undefined],
  ])('文章页署名 / 简介为空或没有资料：%s时与原来一样', async (_, none) => {
    const { container } = await renderArticle({ author: none as null })

    expect(container.querySelector('header p')!.textContent).toBe('发布 2026-12-20 · 约 3 分钟读完')
    expect(screen.queryByRole('region', { name: '关于作者' })).toBeNull()
    expect(container.querySelector('a[href^="/authors/"]')).toBeNull()
    expect(getAuthor).not.toHaveBeenCalled()
  })

  it.each([
    [{ error: { detail: 'body-secret' }, response: new Response(null, { status: 500 }) }, 500],
    [{ error: new DOMException('message-secret', 'TimeoutError') }, 'DOMException'],
  ])('文章页署名 / 简介读不出来：只有笔名链接，记一条 warn %#', async (answer, reason) => {
    vi.mocked(getAuthor).mockResolvedValue(answer as never)
    const logged: string[] = []
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      logged.push(String(chunk))
      return true
    })
    const timeout = vi.spyOn(AbortSignal, 'timeout')
    await renderArticle({ author })

    expect(about().textContent).toBe('关于作者林一')
    // Extra to the article, so it waits no longer than for the related posts.
    const second = timeout.mock.calls.findIndex(([ms]) => ms === 1000)
    expect(vi.mocked(getAuthor).mock.calls[0]![0].signal).toBe(timeout.mock.results[second]!.value)
    expect(logged).toHaveLength(1)
    const { time, ...line } = JSON.parse(logged[0]!) as Record<string, unknown>
    expect(time).toEqual(expect.any(String))
    expect(line).toEqual({
      level: 'warn',
      event: 'read-failed',
      page: 'author',
      reason,
      slug: 'b',
    })
  })

  it('文章页署名 / 英文界面：标题是「About the author」，笔名与简介保持原文', async () => {
    givenProfile('写一点方法和工具')
    await renderEnglish({ author })

    const block = screen.getByRole('region', { name: 'About the author' })
    expect(block.textContent).toBe('About the author林一写一点方法和工具')
  })

  it('文章页署名 / 预览：没有署名与作者链接', async () => {
    const { content, toc } = await renderMarkdown('正文')
    const { container } = render(
      <ArticleView
        title="乙"
        publishedAt="2026-12-20T04:00:00Z"
        updatedAt={null}
        readingMinutes={3}
        tags={[]}
        {...{ content, toc }}
      />,
    )

    expect(container.querySelector('a')).toBeNull()
    expect(screen.queryByText('关于作者')).toBeNull()
  })
})

describe('匿名文章的署名', () => {
  const author = { name: '已注销的作者', handle: null, departed: true }

  beforeEach(() => vi.mocked(getAuthor).mockReset())

  it.each([
    ['zh', renderArticle, '已注销的作者', '关于作者'],
    ['en', renderEnglish, 'Former author', 'About the author'],
  ])(
    '匿名文章的署名 / 各处署名：%s 文章页没有链接，不读作者接口',
    async (_, renderIn, name, aboutTitle) => {
      const { container } = await renderIn({ author })

      expect(container.querySelector('header p')!.textContent!.startsWith(`${name} · `)).toBe(true)
      const about = screen.getByRole('region', { name: aboutTitle })
      expect(about.textContent).toBe(`${aboutTitle}${name}`)
      expect(screen.queryByRole('link', { name })).toBeNull()
      expect(container.querySelector('a[href^="/authors/"]')).toBeNull()
      expect(getAuthor).not.toHaveBeenCalled()
    },
  )
})
