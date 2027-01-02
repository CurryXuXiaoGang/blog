import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { cookies, headers } from 'next/headers'
import { useAccountEntry } from '@/lib/account/AccountEntryProvider'
import { getOpenWriting, listPosts } from '@/lib/api-client'
import { LanguageProvider, useI18n } from '@/lib/i18n/LanguageProvider'
import type { Lang } from '@/lib/i18n/lang'
import RankingPage, { generateMetadata } from './page'

vi.mock('@/lib/api-client', () => ({ getOpenWriting: vi.fn(), listPosts: vi.fn() }))
vi.mock('@/lib/account/AccountEntryProvider', () => ({ useAccountEntry: vi.fn() }))
vi.mock('next/headers', () => ({ cookies: vi.fn(), headers: vi.fn() }))
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  usePathname: () => '/ranking',
}))

const listPostsMock = vi.mocked(listPosts)

const ON = ['latest', 'likes', 'views']
const notFound = { digest: expect.stringContaining('404') }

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
    tags: ['软件'],
    views: 1204 as number | null,
    likes: 46 as number | null,
    author: { name: 'curry', handle: 'curry', departed: false } as {
      name: string
      handle: string | null
      departed: boolean
    } | null,
    language,
  }
}

function given(
  items: ReturnType<typeof post>[],
  total = items.length,
  page = 1,
  sorts: string[] | undefined = ON,
) {
  listPostsMock.mockResolvedValue({ data: { items, page, pageSize: 10, total, sorts } } as never)
}

type Query = { page?: string | string[] }

function givenRequest(acceptLanguage: string | null) {
  vi.mocked(cookies).mockResolvedValue({ get: () => undefined } as never)
  vi.mocked(headers).mockResolvedValue({ get: () => acceptLanguage } as never)
}

const openAt = async (searchParams: Query = {}) =>
  render(await RankingPage({ searchParams: Promise.resolve(searchParams) }))

const metadataAt = (searchParams: Query = {}) =>
  generateMetadata({ searchParams: Promise.resolve(searchParams) })

function SwitchTo({ lang }: { lang: Lang }) {
  const { setLang } = useI18n()
  return <button onClick={() => setLang(lang)}>to {lang}</button>
}

async function englishAt(searchParams: Query = {}) {
  const page = await RankingPage({ searchParams: Promise.resolve(searchParams) })
  return render(
    <LanguageProvider initialLang="en">
      <SwitchTo lang="zh" />
      {page}
    </LanguageProvider>,
  )
}

const listCard = (container: HTMLElement) => within(container.querySelector('section')!)

const currentItem = (name = '分类') =>
  within(screen.getByRole('navigation', { name }))
    .getAllByRole('link')
    .filter((link) => link.getAttribute('aria-current') === 'page')
    .map((link) => link.textContent)

/** The number at the left of each item. */
const ranks = (container: HTMLElement) =>
  listCard(container)
    .getAllByRole('listitem')
    .map((item) => item.firstElementChild!)

function quietLog(): void {
  vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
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
  listPostsMock.mockReset()
  givenRequest('zh-CN')
  document.title = ''
  vi.stubEnv('PUBLIC_SITE_URL', undefined)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

describe('排行榜', () => {
  it('排行榜 / 名次：第 2 页是 11、12，每项只有名次、标题链接、署名与阅读量', async () => {
    given([post('k', '第十一', 'en'), post('l', '第十二')], 12, 2)
    const { container } = await openAt({ page: '2' })

    expect(listPostsMock).toHaveBeenCalledWith(
      expect.objectContaining({ query: { page: 2, sort: 'views' } }),
    )
    expect(ranks(container).map((rank) => rank.textContent)).toEqual(['11', '12'])
    expect(listCard(container).getByRole('list')).toHaveAttribute('start', '11')
    const item = listCard(container).getAllByRole('listitem')[0]!
    const heading = within(item).getByRole('heading', { level: 3, name: '第十一' })
    expect(heading).toHaveAttribute('lang', 'en')
    expect(
      within(item)
        .getAllByRole('link')
        .map((link) => [link.textContent, link.getAttribute('href')]),
    ).toEqual([
      ['第十一', '/posts/k/'],
      ['curry', '/authors/curry/'],
    ])
    expect(within(item).getByRole('link', { name: 'curry' }).className).toMatch(/tap-target/)
    expect(within(item).getByText('1.2k')).toBeInTheDocument()
    expect(within(item).getByText('阅读 1,204')).toBeInTheDocument()
    expect(item).not.toHaveTextContent(/摘要|软件|点赞|46/)
    expect(screen.getByRole('link', { name: '上一页' })).toHaveAttribute('href', '/ranking?page=1')
    expect(screen.queryByRole('link', { name: '下一页' })).not.toBeInTheDocument()
    expect(currentItem()).toEqual(['排行榜'])
  })

  it('排行榜 / 名次：第 1 页从 1 数起，前三名另有样子', async () => {
    given(
      ['a', 'b', 'c', 'd'].map((slug) => post(slug, slug)),
      11,
    )
    const { container } = await openAt()

    expect(ranks(container).map((rank) => rank.textContent)).toEqual(['1', '2', '3', '4'])
    expect(ranks(container).map((rank) => /top/.test(rank.className))).toEqual([
      true,
      true,
      true,
      false,
    ])
    expect(screen.getByRole('link', { name: '下一页' })).toHaveAttribute('href', '/ranking?page=2')
  })

  it('排行榜 / 还没人读过：200、有提示、没有名次；第 2 页是 404', async () => {
    given([], 0)
    const { container } = await openAt()

    expect(listCard(container).getByText('还没有阅读记录')).toBeInTheDocument()
    expect(listCard(container).queryByRole('listitem')).toBeNull()
    await expect(openAt({ page: '2' })).rejects.toMatchObject(notFound)
  })

  it.each([
    ['接口回 404', { error: { status: 404 }, response: new Response(null, { status: 404 }) }],
    ['旧接口没有 sorts', { data: { items: [], page: 1, pageSize: 10, total: 0 } }],
    [
      '接口不提供 views',
      { data: { items: [], page: 1, pageSize: 10, total: 0, sorts: ['latest', 'likes'] } },
    ],
  ])('排行榜 / 开关关着：%s时是 404', async (_, answer) => {
    listPostsMock.mockResolvedValue(answer as never)

    await expect(openAt()).rejects.toMatchObject(notFound)
    expect(await metadataAt()).toEqual({})
  })

  it.each(['0', 'abc', '3', ['1', '1']])('排行榜 / 页码 %j 是 404', async (page) => {
    given([], 11)

    await expect(openAt({ page })).rejects.toMatchObject(notFound)
    expect(await metadataAt({ page })).toEqual({})
  })

  it.each([
    ['500', { error: { detail: 'secret' }, response: new Response(null, { status: 500 }) }, 500],
    ['无响应', { error: new TypeError('secret') }, 'TypeError'],
  ])(
    '排行榜 / 读取失败（%s）：200、提示、重试指向当前地址，没有 canonical 与导航项',
    async (_, answer, reason) => {
      listPostsMock.mockResolvedValue(answer as never)
      const logged: string[] = []
      vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
        logged.push(String(chunk))
        return true
      })
      const { container } = await openAt({ page: '2' })

      const card = listCard(container)
      expect(card.getByText('文章暂时读不出来，请稍后重试')).toBeInTheDocument()
      expect(card.getByRole('link', { name: '重试' })).toHaveAttribute('href', '/ranking?page=2')
      expect(screen.queryByRole('link', { name: '排行榜' })).not.toBeInTheDocument()
      const { time, ...line } = JSON.parse(logged[0]!) as Record<string, unknown>
      expect(time).toEqual(expect.any(String))
      expect(line).toEqual({ level: 'warn', event: 'read-failed', page: 'ranking', reason })
      expect(logged[0]).not.toMatch(/secret/)
      const metadata = await metadataAt({ page: '2' })
      expect(metadata.alternates).toBeUndefined()
      expect(metadata.openGraph).toBeUndefined()
    },
  )

  it('排行榜 / 读取失败：第 1 页的重试指向 /ranking', async () => {
    listPostsMock.mockResolvedValue({ error: new TypeError('fetch failed') } as never)
    quietLog()
    await openAt()

    expect(screen.getByRole('link', { name: '重试' })).toHaveAttribute('href', '/ranking')
  })

  it('排行榜与最热的元信息 / 读不到：只有标题与说明', async () => {
    listPostsMock.mockResolvedValue({ error: new TypeError('fetch failed') } as never)
    quietLog()

    expect(await metadataAt()).toEqual({
      title: '排行榜 · curryxu',
      description: '读 AI、软件、硬件、具身智能、开发工具、项目管理、职场、商业和生活方面的文章。',
    })
  })

  it('排行榜与最热的元信息 / 英文的说明与分享标题', async () => {
    givenRequest('en-US')
    given([post('a', '甲')])
    const result = await metadataAt()
    const description =
      'Posts on AI, software, hardware, embodied AI, developer tools, project management, careers, business and life.'

    expect(result.title).toBe('Most read · curryxu')
    expect(result.openGraph?.title).toBe('Most read')
    expect(result.description).toBe(description)
    expect(result.openGraph?.description).toBe(description)
    expect(JSON.stringify(result)).not.toMatch(/[\u3000-\u9fff\uff00-\uffef]/)
  })

  it.each([
    [{}, 'https://blog.curryxu.com/ranking'],
    [{ page: '1' }, 'https://blog.curryxu.com/ranking'],
    [{ page: '2' }, 'https://blog.curryxu.com/ranking?page=2'],
  ])('排行榜与最热的元信息 / 规范地址与分享字段：%j', async (query, canonical) => {
    given([post('a', '甲')], 11)
    const result = await metadataAt(query)

    expect(result.title).toBe('排行榜 · curryxu')
    expect(result.alternates?.canonical).toBe(canonical)
    expect(result.openGraph).toMatchObject({
      url: canonical,
      title: '排行榜',
      images: [{ url: 'https://blog.curryxu.com/og-default.png' }],
    })
    expect(result.robots).toBeUndefined()
  })

  it('排行榜 / 页头、英文与无障碍：中文的二级标题可见，英文界面换语言时一起换', async () => {
    given([post('a', '甲')])
    await openAt()

    const heading = screen.getByRole('heading', { level: 2, name: '排行榜' })
    expect(heading.className).not.toMatch(/srOnly/)
    expect(document.title).toBe('排行榜 · curryxu')
  })

  it('排行榜 / 页头、英文与无障碍：英文', async () => {
    given([post('a', 'A post', 'en')])
    const { container } = await englishAt()

    expect(screen.getByRole('heading', { level: 2, name: 'Most read' })).toBeInTheDocument()
    expect(document.title).toBe('Most read · curryxu')
    expect(currentItem('Categories')).toEqual(['Most read'])
    expect(listCard(container).getByText('1,204 views')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'to zh' }))

    expect(screen.getByRole('heading', { level: 2, name: '排行榜' })).toBeInTheDocument()
    expect(document.title).toBe('排行榜 · curryxu')
  })

  it('排行榜 / 还没人读过：英文界面是「No reads yet」', async () => {
    given([], 0)
    await englishAt()

    expect(screen.getByText('No reads yet')).toBeInTheDocument()
  })

  it('首页的写文章入口 / 分类页与排行榜：登录后的排行榜有「写文章」', async () => {
    givenReader('signed-in')
    given([post('a', '甲')])
    await openAt()

    expect(screen.getByRole('link', { name: '写文章' })).toHaveAttribute('href', '/write')
  })

  it.each([
    ['zh', '写文章'],
    ['en', 'Write'],
  ] as const)('首页的写文章入口 / 开启时没登录也有写文章（%s）', async (lang, name) => {
    givenOpenWriting(200)
    given([post('a', '甲')])
    render(
      <LanguageProvider initialLang={lang}>
        {await RankingPage({ searchParams: Promise.resolve({}) })}
      </LanguageProvider>,
    )

    expect(screen.getByRole('link', { name }).getAttribute('href')).toContain('/login?next=')
  })

  it('首页的写文章入口 / 关着时只给登录的人：没登录看不到', async () => {
    given([post('a', '甲')])
    await openAt()

    expect(screen.queryByRole('link', { name: '写文章' })).not.toBeInTheDocument()
    expect(document.querySelector('a[href^="/write"]')).toBeNull()
  })

  it.each([
    ['没有文章', () => given([], 0)],
    [
      '读不出来',
      () => listPostsMock.mockResolvedValue({ error: new TypeError('fetch failed') } as never),
    ],
  ])('首页的写文章入口 / 列表%s时照样有', async (_, givenList) => {
    quietLog()
    givenOpenWriting(200)
    givenList()
    await openAt()

    expect(screen.getByRole('link', { name: '写文章' })).toBeInTheDocument()
  })

  it.each([
    [500, [{ level: 'warn', event: 'read-failed', page: 'ranking', reason: 500 }]],
    [404, []],
  ] as const)('首页的写文章入口 / 开关读不出来：%s', async (status, lines) => {
    const logged: string[] = []
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      logged.push(String(chunk))
      return true
    })
    givenOpenWriting(status)
    given([post('a', '甲')])
    await openAt()

    expect(screen.queryByRole('link', { name: '写文章' })).not.toBeInTheDocument()
    expect(logged.map((line) => JSON.parse(line) as object)).toMatchObject(lines)
    expect(logged).toHaveLength(lines.length)
  })

  it('排行榜 / 署名：没有资料不显示', async () => {
    given([{ ...post('a', '甲'), author: null }])
    const { container } = await openAt()

    const item = listCard(container).getByRole('listitem')
    expect(within(item).getAllByRole('link')).toHaveLength(1)
    expect(within(item).getByText('阅读 1,204')).toBeInTheDocument()
  })

  it('排行榜 / 署名：退出写作的写「已注销的作者」，没有链接', async () => {
    given([{ ...post('a', '甲'), author: { name: '旧名', handle: null, departed: true } }])
    const { container } = await openAt()

    const item = listCard(container).getByRole('listitem')
    expect(within(item).getByText('已注销的作者')).toBeInTheDocument()
    expect(within(item).getAllByRole('link')).toHaveLength(1)
    expect(item).not.toHaveTextContent('旧名')
  })
})
