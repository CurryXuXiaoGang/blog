import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { listMyFavorites, unfavoritePost } from '@/lib/api-client'
import { LanguageProvider } from '@/lib/i18n/LanguageProvider'
import { Favorites } from './index'

vi.mock('@/lib/api-client', () => ({ listMyFavorites: vi.fn(), unfavoritePost: vi.fn() }))
vi.mock('@/lib/account/AccountEntryProvider', () => ({
  useAccountEntry: () => ({ entry: 'pending', authUrl: 'https://auth.example.test' }),
}))

const ok = (data: object) => ({ data, response: new Response(null, { status: 200 }) }) as never
const refused = (status: number, body: object = {}) =>
  ({ error: { status, ...body }, response: new Response(null, { status }) }) as never

const post = (n: number) => ({
  slug: `p${n}`,
  title: `第 ${n} 篇`,
  favoritedAt: '2026-12-30T18:00:00Z',
})
/** Posts `from` down to `to`, as one page of `total`. */
const listed = (from: number, to: number, total: number, page = 1) =>
  ok({
    items: Array.from({ length: Math.max(0, from - to + 1) }, (_, i) => post(from - i)),
    page,
    pageSize: 10,
    total,
  })

async function open(page = 1, lang: 'zh' | 'en' = 'zh') {
  const view = render(
    <LanguageProvider initialLang={lang}>
      <Favorites page={page} />
    </LanguageProvider>,
  )
  await act(async () => {})
  return view
}

const click = (button: HTMLElement) => act(async () => void fireEvent.click(button))
const titles = () => screen.queryAllByRole('listitem').map((li) => within(li).getByRole('link'))
const remove = (n: number) => screen.getByRole('button', { name: `取消收藏：第 ${n} 篇` })

beforeEach(() => {
  window.history.replaceState(null, '', '/me')
  vi.mocked(listMyFavorites)
    .mockReset()
    .mockResolvedValue(listed(11, 2, 11))
  vi.mocked(unfavoritePost)
    .mockReset()
    .mockResolvedValue(ok({ liked: false, favorited: false }))
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('我的收藏列表', () => {
  it('有收藏 / 第 1 页 10 篇，最新的在最前，有下一页', async () => {
    await open()

    expect(listMyFavorites).toHaveBeenCalledExactlyOnceWith({
      baseUrl: '',
      signal: expect.any(AbortSignal),
      query: { page: 1, page_size: 10 },
    })
    expect(titles()).toHaveLength(10)
    expect(titles()[0]).toHaveTextContent('第 11 篇')
    expect(titles()[0]).toHaveAttribute('href', '/posts/p11/')
    // The date is Shanghai's.
    expect(screen.getAllByText(/收藏于/)[0]).toHaveTextContent('收藏于 2026-12-31')
    expect(screen.getByRole('link', { name: '下一页' })).toHaveAttribute('href', '/me?page=2')
    expect(screen.queryByRole('link', { name: '上一页' })).toBeNull()
  })

  it('空状态 / 「还没有收藏」与回首页的链接', async () => {
    vi.mocked(listMyFavorites).mockResolvedValue(listed(0, 1, 0))
    await open()

    expect(screen.getByText('还没有收藏')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '回到博客首页' })).toHaveAttribute('href', '/')
  })

  it('未登录 / 「需要登录」与登录链接，没有任何收藏', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 401 })),
    )
    vi.mocked(listMyFavorites).mockResolvedValue(refused(401))
    await open()

    expect(screen.getByRole('status')).toHaveTextContent('需要登录')
    expect(screen.getByRole('link', { name: '登录' })).toHaveAttribute(
      'href',
      `https://auth.example.test/login?next=${encodeURIComponent(window.location.href)}`,
    )
    expect(screen.queryByRole('listitem')).toBeNull()
    expect(screen.queryByText('还没有收藏')).toBeNull()
  })

  it('登录服务不可达 / 可以重试，没有登录链接', async () => {
    vi.mocked(listMyFavorites).mockResolvedValue(refused(503, { code: 'auth_unavailable' }))
    await open()

    expect(screen.getByRole('status')).toHaveTextContent('暂时无法确认身份')
    expect(screen.getByRole('button', { name: '重试' })).toBeInTheDocument()
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('读取失败 / 「暂时读不出来」，重试后显示列表', async () => {
    vi.mocked(listMyFavorites).mockResolvedValueOnce(refused(500))
    await open()
    expect(screen.getByRole('status')).toHaveTextContent('暂时读不出来')

    await click(screen.getByRole('button', { name: '重试' }))
    expect(titles()).toHaveLength(10)
    expect(screen.queryByText('暂时读不出来')).toBeNull()
    expect(screen.getByRole('heading', { name: '我的收藏' })).toHaveFocus()
  })

  it('默认关闭 / 接口 404：不显示这一块', async () => {
    vi.mocked(listMyFavorites).mockResolvedValue(refused(404))
    const { container } = await open()

    expect(container).toBeEmptyDOMElement()
  })

  it('读取超过 1 秒才显示「正在读取」', async () => {
    vi.useFakeTimers()
    vi.mocked(listMyFavorites).mockReturnValue(new Promise(() => {}) as never)
    const { container } = await open()
    await act(() => vi.advanceTimersByTimeAsync(999))
    expect(container).toBeEmptyDOMElement()

    await act(() => vi.advanceTimersByTimeAsync(1))
    expect(screen.getByText('正在读取')).toBeInTheDocument()
  })

  it('取消收藏 / 移走这一篇并重新读取，读屏得到通知', async () => {
    await open()
    vi.mocked(listMyFavorites).mockResolvedValue(listed(10, 1, 10))
    await click(remove(11))

    expect(unfavoritePost).toHaveBeenCalledExactlyOnceWith({
      baseUrl: '',
      signal: expect.any(AbortSignal),
      path: { slug: 'p11' },
    })
    expect(titles()).toHaveLength(10)
    expect(titles()[0]).toHaveTextContent('第 10 篇')
    expect(screen.getByText('已取消收藏：第 11 篇')).toHaveAttribute('role', 'status')
    expect(screen.getByRole('heading', { name: '我的收藏' })).toHaveFocus()
  })

  it('取消收藏 / 这一页空了就到上一页', async () => {
    window.history.replaceState(null, '', '/me?page=2')
    vi.mocked(listMyFavorites).mockResolvedValueOnce(listed(1, 1, 11, 2))
    await open(2)
    expect(titles()).toHaveLength(1)

    vi.mocked(listMyFavorites)
      .mockResolvedValueOnce(listed(0, 1, 10, 2))
      .mockResolvedValueOnce(listed(11, 2, 10))
    await click(remove(1))

    expect(titles()).toHaveLength(10)
    expect(window.location.pathname + window.location.search).toBe('/me')
    expect(screen.queryByText('还没有收藏')).toBeNull()
  })

  it('取消收藏 / 失败：仍在列表里，可以重试', async () => {
    await open()
    vi.mocked(unfavoritePost).mockResolvedValueOnce(refused(500))
    await click(remove(11))
    expect(titles()).toHaveLength(10)
    expect(screen.getByText('没有保存成功')).toBeInTheDocument()

    let give!: (answer: never) => void
    vi.mocked(unfavoritePost).mockReturnValue(new Promise((resolve) => (give = resolve)) as never)
    vi.mocked(listMyFavorites).mockResolvedValue(listed(10, 1, 10))
    await click(screen.getByRole('button', { name: '重试' }))
    // The retry button is gone; the keyboard goes on from the button it was about.
    expect(remove(11)).toHaveFocus()

    await act(async () => give(ok({ liked: false, favorited: false })))
    expect(titles()[0]).toHaveTextContent('第 10 篇')
    expect(screen.queryByText('没有保存成功')).toBeNull()
  })

  it('取消收藏 / 文章刚下线（404）：重新读取，不再列出它', async () => {
    await open()
    vi.mocked(unfavoritePost).mockResolvedValue(refused(404))
    vi.mocked(listMyFavorites).mockResolvedValue(listed(10, 1, 10))
    await click(remove(11))

    expect(screen.queryByRole('link', { name: '第 11 篇' })).toBeNull()
    expect(screen.queryByText('没有保存成功')).toBeNull()
  })

  it('从后退缓存恢复时先清空再读取：可能换了人', async () => {
    await open()
    let give!: (answer: never) => void
    vi.mocked(listMyFavorites).mockReturnValue(new Promise((resolve) => (give = resolve)) as never)
    const event = Object.assign(new Event('pageshow'), { persisted: true })
    await act(async () => void window.dispatchEvent(event))
    expect(screen.queryByRole('listitem')).toBeNull()

    await act(async () => give(listed(0, 1, 0)))
    expect(screen.getByText('还没有收藏')).toBeInTheDocument()
  })

  it('英文界面', async () => {
    vi.mocked(listMyFavorites).mockResolvedValue(listed(0, 1, 0))
    await open(1, 'en')

    expect(screen.getByRole('heading', { name: 'My favorites' })).toBeInTheDocument()
    expect(screen.getByText('No favorites yet')).toBeInTheDocument()
  })
})
