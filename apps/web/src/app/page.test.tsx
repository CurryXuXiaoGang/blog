import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { listPosts } from '@/lib/api-client'
import HomePage, { generateMetadata } from './page'

vi.mock('@/lib/api-client', () => ({ listPosts: vi.fn() }))

const listPostsMock = vi.mocked(listPosts)

function post(slug: string, title: string) {
  return {
    slug,
    title,
    summary: `${title}的摘要`,
    coverImageUrl: null,
    url: `https://blog.curryxu.com/posts/${slug}/`,
    publishedAt: '2026-12-26T17:00:00Z',
    updatedAt: '2026-12-26T17:00:00Z',
    readingMinutes: 6,
  }
}

function givenPosts(items: ReturnType<typeof post>[], total = items.length, page = 1) {
  listPostsMock.mockResolvedValue({ data: { items, page, pageSize: 10, total } } as never)
}

async function renderHome(page?: string) {
  return render(await HomePage({ searchParams: Promise.resolve(page ? { page } : {}) }))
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

describe('首页版式', () => {
  it('首页版式 / 阅读顺序不随版式改变：h1、作者卡片、列表卡片', async () => {
    givenPosts([post('a', '甲')])
    const { container } = await renderHome()

    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)

    const h1 = screen.getByRole('heading', { level: 1, name: '博客' })
    const author = h1.nextElementSibling!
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
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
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
