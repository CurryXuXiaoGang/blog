import { act, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PostList, PostTag } from '@/features/post-listing'
import { getAuthor, type PostDetail } from '@/lib/api-client'
import { LanguageProvider } from '@/lib/i18n/LanguageProvider'
import { followSections } from './followSections'
import { Article, ArticleView, renderMarkdown } from './index'

vi.mock('@/lib/api-client', () => ({ getAuthor: vi.fn() }))
vi.mock('./followSections', () => ({ followSections: vi.fn() }))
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
  render(await Article({ Tag: PostTag, post: post(overrides) }))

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

  it('文章页标题区 / 次序与标签的位置：同在一行，「发布」只给读屏，时长带时钟图标', async () => {
    vi.mocked(getAuthor).mockResolvedValueOnce({
      data: { bio: '', postCount: 1, views: 1 },
    } as never)
    const { container } = render(
      await Article({
        Tag: PostTag,
        post: post({
          author: { name: '林一', handle: 'linyi', departed: false },
          updatedAt: '2026-12-28T04:00:00Z',
          tags: ['软件'],
        }),
        stats: <span>1,204</span>,
      }),
    )

    const line = container.querySelector('header > h1 + div')!
    expect(textsOf(line)).toEqual([
      '林一',
      '发布 2026-12-20',
      '更新 2026-12-28',
      '1,204',
      '约 3 分钟读完',
      '软件',
    ])
    expect(line.textContent).not.toContain('·')
    expect(line.querySelector('[class*="srOnly"]')!.textContent!.trim()).toBe('发布')
    expect(line.children[4]!.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true')
    expect(line.lastElementChild!.tagName).toBe('UL')
  })

  it.each([
    ['什么都没有时标题下没有空行', [], 1],
    ['只有标签时只有标签', ['软件'], 2],
  ])('文章页标题区 / 次序与标签的位置：%s', (_, tags, parts) => {
    const { container } = render(
      <ArticleView
        Tag={PostTag}
        title="示例"
        publishedAt={null}
        updatedAt={null}
        readingMinutes={null}
        tags={tags}
        content={null}
        toc={[]}
      />,
    )

    const header = container.querySelector('header')!
    expect(header.children).toHaveLength(parts)
    expect(header.textContent).toBe(['示例', ...tags].join(''))
  })
})

describe('文章页的标签', () => {
  const NAMES = ['示例', 'C# / 机器学习?']

  it('文章页的标签 / 点标签：按作者的顺序在日期下，链接到该标签的列表', async () => {
    const { container } = await renderArticle({ tags: NAMES })

    const list = within(container.querySelector('header')!).getByRole('list')
    expect(list.parentElement!.textContent).toContain('发布 2026-12-20')
    expect(list.parentElement!.lastElementChild).toBe(list)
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

  it('文章页的标签 / 点标签：和首页列表里的标签是同一个样子', async () => {
    const { container } = await renderArticle({ tags: NAMES })
    const item = { ...post({ tags: NAMES }), coverImageUrl: null }
    const list = render(<PostList posts={[item]} />)

    const tagsIn = (root: Element) =>
      [...root.querySelectorAll('a[href^="/tags?"]')].map((tag) => tag.outerHTML)
    expect(tagsIn(container)).toHaveLength(2)
    expect(tagsIn(container)).toEqual(tagsIn(list.container))
  })

  it('文章页的标签 / 没有标签：标题区没有列表', async () => {
    const { container } = await renderArticle()

    expect(container.querySelector('header ul')).toBeNull()
  })

  it('文章页的标签 / 旧接口的回应没有 tags：照常显示，没有列表', async () => {
    const old: Partial<PostDetail> = post()
    delete old.tags
    const { container } = render(await Article({ Tag: PostTag, post: old as PostDetail }))

    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('乙')
    expect(container.querySelector('header ul')).toBeNull()
  })
})

/** What each part of the line under the title says. */
const textsOf = (line: Element) => [...line.children].map((part) => part.textContent)

/** The words in the title row; the stylesheet shows one of the last two. */
const tocTitle = (toc: Element) =>
  [...toc.querySelectorAll('summary > span')].map((part) => part.textContent)

describe('文章目录', () => {
  it('文章目录 / 宽屏与手机：二三级标题不少于 3 个时有两份目录，各项链接到标题', async () => {
    const { container } = await renderArticle({
      bodyMarkdown: '## 一\n\n### 二\n\n## 三',
    })

    const details = container.querySelector<HTMLDetailsElement>('details[data-toc="inline"]')!
    expect(details.open).toBe(false)
    expect(details.querySelector('summary > span')!.textContent).toBe('目录')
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

  it('文章目录 / 收起：两份都能收起，右栏那份默认展开，标题行有「收起」「展开」', async () => {
    const { container } = await renderArticle({ bodyMarkdown: headings(3) })

    const nav = screen.getByRole('navigation', { name: '目录' })
    expect(nav.hasAttribute('data-toc-scroll')).toBe(true)
    const aside = nav.querySelector<HTMLDetailsElement>('details[data-toc="aside"]')!
    expect(aside.open).toBe(true)
    expect(container.querySelectorAll('[data-toc]')).toHaveLength(2)
    for (const toc of container.querySelectorAll('[data-toc]')) {
      expect(tocTitle(toc)).toEqual(['目录', '收起', '展开'])
    }
  })

  it('文章目录 / 英文界面的目录：标题行是 Contents、Hide、Show', async () => {
    const { container } = await renderEnglish({ bodyMarkdown: headings(3) })

    expect(container.querySelectorAll('[data-toc]')).toHaveLength(2)
    for (const toc of container.querySelectorAll('[data-toc]')) {
      expect(tocTitle(toc)).toEqual(['Contents', 'Hide', 'Show'])
    }
  })

  it('文章目录 / 标题不足：只有 2 个时没有目录', async () => {
    const { container } = await renderArticle({ bodyMarkdown: headings(2) })

    expect(container.querySelector('details')).toBeNull()
    expect(screen.queryByRole('navigation', { name: '目录' })).toBeNull()
    expect(screen.queryByText('目录')).toBeNull()
  })
})

describe('文章目录 / 看到哪一节就标哪一节', () => {
  /** Long enough for the download to have arrived. */
  const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)))
  beforeEach(() => vi.mocked(followSections).mockReset())

  it('有目录的文章页才跟着读，离开时停下', async () => {
    const stop = vi.fn()
    vi.mocked(followSections).mockReturnValue(stop)
    const { unmount } = await renderArticle({ bodyMarkdown: headings(3) })
    await waitFor(() => expect(followSections).toHaveBeenCalledTimes(1))
    expect(stop).not.toHaveBeenCalled()

    unmount()
    await waitFor(() => expect(stop).toHaveBeenCalledTimes(1))
  })

  it('标题不足 3 个时不跟', async () => {
    await renderArticle({ bodyMarkdown: headings(2) })
    await settle()
    expect(followSections).not.toHaveBeenCalled()
  })

  it('预览不跟', async () => {
    const { content, toc } = await renderMarkdown(headings(3))
    const { container } = render(
      <ArticleView
        Tag={PostTag}
        title="示例"
        publishedAt={null}
        updatedAt={null}
        readingMinutes={null}
        tags={[]}
        {...{ content, toc }}
      />,
    )
    await settle()
    expect(container.querySelectorAll('[data-toc]')).toHaveLength(2)
    expect(followSections).not.toHaveBeenCalled()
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
      {await Article({ Tag: PostTag, post: post(overrides) })}
    </LanguageProvider>,
  )

describe('英文界面的文章页', () => {
  it('英文界面的文字 / 文章页：发布信息、目录与上下篇', async () => {
    const { container } = await renderEnglish({
      updatedAt: '2026-12-28T04:00:00Z',
      bodyMarkdown: headings(3),
    })

    expect(textsOf(container.querySelector('header > div')!)).toEqual([
      'Published 2026-12-20',
      'Updated 2026-12-28',
      '3 min read',
    ])
    expect(container.querySelector('[data-toc="inline"] summary > span')!.textContent).toBe(
      'Contents',
    )
    const toc = screen.getByRole('navigation', { name: 'Contents' })
    expect(toc.querySelector('summary > span')!.textContent).toBe('Contents')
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
      container.querySelector('header > div')!,
      container.querySelector('[data-toc="inline"] summary')!,
      screen.getByRole('navigation', { name: 'Contents' }),
      screen.getByRole('navigation', { name: 'Contents' }).querySelector('summary')!,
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
          Tag={PostTag}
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

    expect(textsOf(container.querySelector('header > div')!)).toEqual([
      'Published 2026-12-20',
      '3 min read',
    ])
    expect(screen.getByRole('navigation', { name: 'Contents' })).toBeTruthy()
    expect(container.querySelector('[data-toc="inline"] summary > span')!.textContent).toBe(
      'Contents',
    )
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
        {await Article({
          Tag: PostTag,
          post: post({ language: 'en', tags: ['示例'], bodyMarkdown: BODY }),
        })}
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

/** Both copies of the card, beside the article and after the body; the stylesheet shows one. */
function cards(name = '关于作者') {
  const found = screen.getAllByRole('region', { name })
  expect(found).toHaveLength(2)
  return found
}

describe('文章页署名', () => {
  const author = { name: '林一', handle: 'linyi', departed: false }

  function givenProfile(bio: string) {
    vi.mocked(getAuthor).mockResolvedValue({ data: { ...author, bio, postCount: 1 } } as never)
  }

  beforeEach(() => vi.mocked(getAuthor).mockReset())
  afterEach(() => vi.restoreAllMocks())

  it('文章页署名 / 署名与关于作者：标题下与正文后各有链接，简介在相关文章之前', async () => {
    givenProfile('写一点方法和工具')
    const { container } = render(
      await Article({ Tag: PostTag, post: post({ author }), related: <p>相关在这里</p> }),
    )

    const header = container.querySelector('header')!
    expect(textsOf(header.querySelector('h1 + div')!)).toEqual([
      '林一',
      '发布 2026-12-20',
      '约 3 分钟读完',
    ])
    const byline = within(header).getByRole('link', { name: '林一' })
    expect(byline.getAttribute('href')).toBe('/authors/linyi/')
    expect(byline.hasAttribute('lang')).toBe(false)
    for (const card of cards()) {
      expect(within(card).getByRole('link', { name: '林一' }).getAttribute('href')).toBe(
        '/authors/linyi/',
      )
      expect(card.textContent).toBe('关于作者林林一写一点方法和工具1 文章')
    }
    const end = cards()[1]!
    const { DOCUMENT_POSITION_FOLLOWING: FOLLOWING } = Node
    expect(screen.getByText('正文').compareDocumentPosition(end) & FOLLOWING).toBeTruthy()
    expect(end.compareDocumentPosition(screen.getByText('相关在这里')) & FOLLOWING).toBeTruthy()

    expect(getAuthor).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ path: { handle: 'linyi' }, cache: 'no-store' }),
    )
  })

  it('文章页署名 / 简介为空或没有资料：简介为空时「关于作者」只有笔名', async () => {
    givenProfile('')
    await renderArticle({ author })

    for (const card of cards()) {
      expect(card.textContent).toBe('关于作者林林一1 文章')
      // No empty line where the bio would be.
      expect([...card.querySelectorAll('p')].filter((p) => !p.textContent)).toEqual([])
    }
  })

  it.each([
    ['开关关闭或账号没有资料', null],
    ['旧接口的回应没有 author', undefined],
  ])('文章页署名 / 简介为空或没有资料：%s时与原来一样', async (_, none) => {
    const { container } = await renderArticle({ author: none as null })

    expect(textsOf(container.querySelector('header > div')!)).toEqual([
      '发布 2026-12-20',
      '约 3 分钟读完',
    ])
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

    for (const card of cards()) expect(card.textContent).toBe('关于作者林林一')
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

    for (const card of cards('About the author')) {
      expect(card.textContent).toBe('About the author林林一写一点方法和工具1 Post')
    }
  })

  it('文章页署名 / 预览：没有署名与作者链接', async () => {
    const { content, toc } = await renderMarkdown('正文')
    const { container } = render(
      <ArticleView
        Tag={PostTag}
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

describe('作者卡片', () => {
  const given = (profile: {
    name: string
    bio?: string
    postCount: number
    views: number | null
  }) => {
    const author = { name: profile.name, handle: 'someone', departed: false }
    vi.mocked(getAuthor).mockResolvedValue({ data: { ...author, bio: '', ...profile } } as never)
    return author
  }
  const initials = () => cards().map((c) => c.querySelector('[aria-hidden="true"]')?.textContent)

  beforeEach(() => vi.mocked(getAuthor).mockReset())
  afterEach(() => vi.restoreAllMocks())

  it('作者卡片 / 电脑与手机：两份内容相同，两份都在正文之后，第二份在相关文章之前', async () => {
    const author = given({ name: 'curry', bio: '写技术', postCount: 18, views: 12345 })
    render(await Article({ Tag: PostTag, post: post({ author }), related: <p>相关在这里</p> }))

    const [side, end] = cards() as [HTMLElement, HTMLElement]
    for (const card of [side, end]) {
      const initial = within(card).getByText('C')
      expect(initial.getAttribute('aria-hidden')).toBe('true')
      expect(within(card).getByRole('link').textContent).toBe('curry')
      expect(within(card).getByText('写技术')).toBeTruthy()
      expect(within(card).getByText('18').parentElement!.textContent).toBe('18 文章')
      expect(within(card).getByText('12k').parentElement!.textContent).toBe('12k 阅读')
      expect(within(card).queryByRole('button')).toBeNull()
    }
    expect(side.textContent).toBe(end.textContent)
    expect(side.getAttribute('aria-labelledby')).not.toBe(end.getAttribute('aria-labelledby'))

    const { DOCUMENT_POSITION_FOLLOWING: FOLLOWING } = Node
    const body = screen.getByText('正文')
    // Tab meets the title and the body before the column beside them.
    expect(body.compareDocumentPosition(side) & FOLLOWING).toBeTruthy()
    expect(side.compareDocumentPosition(end) & FOLLOWING).toBeTruthy()
    expect(end.compareDocumentPosition(screen.getByText('相关在这里')) & FOLLOWING).toBeTruthy()
  })

  it('作者卡片 / 电脑与手机：右栏里卡片在目录之前', async () => {
    const author = given({ name: 'curry', postCount: 18, views: 12345 })
    await renderArticle({ author, bodyMarkdown: headings(3) })

    const nav = screen.getByRole('navigation', { name: '目录' })
    expect(nav.parentElement).toBe(cards()[0]!.parentElement)
    expect(nav.previousElementSibling).toBe(cards()[0])
  })

  it.each([
    [1, 1, '1 Post', '1 View'],
    [1, 12345, '1 Post', '12k Views'],
    [2, 0, '2 Posts', '0 Views'],
  ])('作者卡片 / 英文界面：%d 篇、%d 次', async (postCount, views, posts, reads) => {
    const author = given({ name: '林一', bio: '写技术', postCount, views })
    await renderEnglish({ author })

    for (const card of cards('About the author')) {
      expect(card.textContent).toBe(`About the author林林一写技术${posts}${reads}`)
    }
  })

  it('作者卡片 / 缺一部分：阅读量关着时没有阅读那一格', async () => {
    const author = given({ name: 'curry', bio: '写技术', postCount: 18, views: null })
    await renderArticle({ author })

    for (const card of cards()) {
      expect(card.textContent).toBe('关于作者Ccurry写技术18 文章')
      expect(within(card).getByText('18').parentElement!.parentElement!.children).toHaveLength(1)
    }
  })

  it('作者卡片 / 缺一部分：作者接口返回 500 时只有第一个字和笔名', async () => {
    vi.spyOn(process.stdout, 'write').mockReturnValue(true)
    vi.mocked(getAuthor).mockResolvedValue({
      error: {},
      response: new Response(null, { status: 500 }),
    } as never)
    await renderArticle({ author: { name: 'curry', handle: 'curry', departed: false } })

    for (const card of cards()) {
      expect(card.textContent).toBe('关于作者Ccurry')
      expect(within(card).getByRole('link').getAttribute('href')).toBe('/authors/curry/')
    }
  })

  it.each([
    ['👨‍👩‍👧一家', '👨‍👩‍👧'],
    ['林一', '林'],
    ['éa', 'É'],
    ['abcdefghijklmnopqrstuvwxyzabcd', 'A'],
  ])('作者卡片 / 笔名以表情或长字开头：%s 的第一个字是 %s', async (name, initial) => {
    await renderArticle({ author: given({ name, postCount: 1, views: 1 }) })

    expect(initials()).toEqual([initial, initial])
  })

  it('作者卡片 / 笔名与简介里的标签只当文字', async () => {
    const name = '<b>林一</b><img src=x onerror=alert(1)>'
    const bio = '<script>alert(2)</script><b>写技术</b><img src=x onerror=alert(3)>'
    const author = given({ name, bio, postCount: 18, views: 12345 })
    const { container } = await renderArticle({ author })

    const markup = 'b, img, script'
    for (const card of cards()) {
      const link = within(card).getByRole('link')
      expect(link.textContent).toBe(name)
      // The name and the bio; the numbers below have a `b` of their own.
      const words = link.parentElement!.parentElement!
      expect(words.textContent).toBe(`${name}${bio}`)
      expect(words.querySelector(markup)).toBeNull()
    }
    expect(initials()).toEqual(['<', '<'])
    const byline = container.querySelector('header')!
    expect(within(byline).getByRole('link').textContent).toBe(name)
    expect(byline.querySelector(markup)).toBeNull()
  })

  it('作者卡片 / 作者资料关着：只有 2 个标题时没有卡片、目录，也没有右栏', async () => {
    const { container } = await renderArticle({ author: null, bodyMarkdown: headings(2) })

    expect(screen.queryByRole('region')).toBeNull()
    expect(screen.queryByRole('navigation', { name: '目录' })).toBeNull()
    // Straight after the title block and the body come the previous and next posts.
    const sheet = container.querySelector('header')!.parentElement!
    expect(sheet.nextElementSibling!.tagName).toBe('NAV')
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

      const line = container.querySelector('header > div')!
      expect(line.firstChild!.textContent).toBe(name)
      for (const card of cards(aboutTitle)) expect(card.textContent).toBe(`${aboutTitle}${name}`)
      expect(screen.queryByRole('link', { name })).toBeNull()
      expect(container.querySelector('a[href^="/authors/"]')).toBeNull()
      expect(getAuthor).not.toHaveBeenCalled()
    },
  )
})

describe('关注和取消关注 / 作者卡片上的位置', () => {
  const author = { name: '林一', handle: 'linyi', departed: false }
  const follow = vi.fn((handle: string) => <button type="button">关注 {handle}</button>)

  beforeEach(() => {
    vi.mocked(getAuthor).mockReset()
    follow.mockClear()
  })

  const renderWith = async (profile: object, by: PostDetail['author'] = author) => {
    vi.mocked(getAuthor).mockResolvedValue({ data: { bio: '', postCount: 1, ...profile } } as never)
    return render(await Article({ Tag: PostTag, post: post({ author: by }), follow }))
  }
  const cards = (container: HTMLElement) => [
    ...container.querySelectorAll('section[aria-labelledby^="about-author"]'),
  ]

  it('关注和取消关注 / 能关注：两份卡片末尾都有按钮', async () => {
    const { container } = await renderWith({ followable: true })

    expect(follow).toHaveBeenCalledExactlyOnceWith('linyi')
    expect(cards(container)).toHaveLength(2)
    for (const card of cards(container)) {
      expect(card.lastElementChild!.textContent).toBe('关注 linyi')
    }
  })

  it.each([
    ['接口说不能', { followable: false }, author],
    ['旧接口没有这一项', {}, author],
    ['作者已注销', { followable: true }, { name: '已注销的作者', handle: null, departed: true }],
    ['文章没有署名', { followable: true }, null],
  ])('关注默认关闭 / 不留空位：%s', async (_, profile, by) => {
    const { container } = await renderWith(profile, by)

    expect(follow).not.toHaveBeenCalled()
    expect(container.textContent).not.toContain('关注 ')
    for (const card of cards(container)) {
      expect(card.textContent).not.toContain('关注 ')
      for (const part of card.querySelectorAll('div')) expect(part).not.toBeEmptyDOMElement()
    }
  })
})
