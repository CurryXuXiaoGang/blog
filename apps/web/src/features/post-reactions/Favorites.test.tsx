import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { listMyFavorites, setReaction } from '@/lib/api-client'
import { LanguageProvider } from '@/lib/i18n/LanguageProvider'
import { Favorites } from './index'

vi.mock('@/lib/api-client', () => ({ listMyFavorites: vi.fn(), setReaction: vi.fn() }))
vi.mock('@/lib/account/AccountEntryProvider', () => ({
  useAccountEntry: () => ({ entry: 'pending', authUrl: 'https://auth.example.test' }),
}))

const ok = (data: object) => ({ data, response: new Response(null, { status: 200 }) }) as never
const refused = (status: number, body: object = {}) =>
  ({ error: { status, ...body }, response: new Response(null, { status }) }) as never

const post = (n: number) => ({
  slug: `p${n}`,
  title: `第 ${n} 篇`,
  language: 'zh',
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

const onRead = vi.fn()
const onSignedOut = vi.fn()
const onWentOffline = vi.fn()

// Only a request whose body cancels a favorite reaches this.
const unfavoritePost = vi.fn<(options: Parameters<typeof setReaction>[0]) => Promise<never>>()

async function open(page = 1, lang: 'zh' | 'en' = 'zh') {
  const view = render(
    <LanguageProvider initialLang={lang}>
      <Favorites
        page={page}
        onRead={onRead}
        onSignedOut={onSignedOut}
        onWentOffline={onWentOffline}
      />
    </LanguageProvider>,
  )
  await act(async () => {})
  return view
}

const click = (button: HTMLElement) => act(async () => void fireEvent.click(button))
const titles = () => screen.queryAllByRole('listitem').map((li) => within(li).getByRole('link'))
const remove = (n: number) => screen.getByRole('button', { name: `取消收藏：第 ${n} 篇` })

beforeEach(() => {
  onRead.mockReset()
  onSignedOut.mockReset()
  onWentOffline.mockReset()
  window.history.replaceState(null, '', '/me')
  vi.mocked(listMyFavorites)
    .mockReset()
    .mockResolvedValue(listed(11, 2, 11))
  unfavoritePost.mockReset().mockResolvedValue(ok({ liked: false, favorited: false }))
  vi.mocked(setReaction)
    .mockReset()
    .mockImplementation((options) => {
      const { kind, on } = options.body
      if (kind !== 'favorite' || on) throw new Error(`unexpected write: ${kind} ${on}`)
      return unfavoritePost(options) as never
    })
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

  it('未登录 / 自己什么都不显示，交给页面说明', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 401 })),
    )
    vi.mocked(listMyFavorites).mockResolvedValue(refused(401))
    const { container } = await open()

    expect(onSignedOut).toHaveBeenCalledOnce()
    expect(onRead).not.toHaveBeenCalled()
    expect(container).toBeEmptyDOMElement()
  })

  it('取消收藏时登录已失效 / 交给页面说明', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 401 })),
    )
    await open()
    expect(onRead).toHaveBeenCalledExactlyOnceWith(true)
    unfavoritePost.mockResolvedValue(refused(401))
    await click(remove(11))

    expect(onSignedOut).toHaveBeenCalledOnce()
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
    expect(onRead).toHaveBeenCalledExactlyOnceWith(false)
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

    expect(setReaction).toHaveBeenCalledExactlyOnceWith({
      baseUrl: '',
      signal: expect.any(AbortSignal),
      body: { slug: 'p11', kind: 'favorite', on: false },
    })
    expect(titles()).toHaveLength(10)
    expect(titles()[0]).toHaveTextContent('第 10 篇')
    const removed = screen.getByText('已取消收藏：')
    expect(removed).toHaveTextContent(/^已取消收藏：第 11 篇$/)
    expect(removed.closest('[role="status"]')).not.toBeNull()
    expect(screen.getByRole('heading', { name: '我的收藏' })).toHaveFocus()
    expect(onWentOffline).not.toHaveBeenCalled()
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
    unfavoritePost.mockResolvedValueOnce(refused(500))
    await click(remove(11))
    expect(titles()).toHaveLength(10)
    expect(screen.getByText('没有保存成功')).toBeInTheDocument()

    let give!: (answer: never) => void
    unfavoritePost.mockReturnValue(new Promise((resolve) => (give = resolve)) as never)
    vi.mocked(listMyFavorites).mockResolvedValue(listed(10, 1, 10))
    await click(screen.getByRole('button', { name: '重试' }))
    // The retry button is gone; the keyboard goes on from the button it was about.
    expect(remove(11)).toHaveFocus()

    await act(async () => give(ok({ liked: false, favorited: false })))
    expect(titles()[0]).toHaveTextContent('第 10 篇')
    expect(screen.queryByText('没有保存成功')).toBeNull()
  })

  it('点赞收藏的频率限制 / 取消收藏被限：每个按钮都不可用并说明原因，到时间才恢复', async () => {
    await open()
    unfavoritePost.mockResolvedValueOnce(refused(429, { retryAfterSeconds: 30 }))
    expect(remove(11)).not.toHaveAccessibleDescription()
    vi.useFakeTimers()
    await click(remove(11))
    await act(() => vi.advanceTimersByTimeAsync(29_999))

    // The limit counts them all together.
    for (const n of [11, 10, 2]) {
      expect(remove(n)).toHaveAttribute('aria-disabled', 'true')
      expect(remove(n)).toHaveAccessibleDescription('操作太频繁，请在 30 秒后再试')
      await click(remove(n))
    }
    expect(unfavoritePost).toHaveBeenCalledTimes(1)
    expect(titles()).toHaveLength(10)

    await act(() => vi.advanceTimersByTimeAsync(1))
    expect(screen.queryByText(/操作太频繁/)).toBeNull()
    expect(remove(10)).toHaveAttribute('aria-disabled', 'false')
    await click(remove(10))
    expect(unfavoritePost).toHaveBeenCalledTimes(2)
  })

  it('点赞收藏的频率限制 / 被限的那篇随列表更新不见了：其余按钮不会一直不可用', async () => {
    await open()
    let give!: (answer: never) => void
    vi.mocked(listMyFavorites).mockReturnValue(new Promise((resolve) => (give = resolve)) as never)
    await click(remove(11))
    unfavoritePost.mockResolvedValueOnce(refused(429, { retryAfterSeconds: 30 }))
    await click(remove(10))
    expect(remove(9)).toHaveAttribute('aria-disabled', 'true')

    // Removed in another window meanwhile.
    await act(async () => give(listed(9, 1, 9)))
    expect(remove(9)).toHaveAttribute('aria-disabled', 'false')
  })

  it('取消时文章刚下线 / 不显示「已取消收藏」并调 onWentOffline', async () => {
    await open()
    unfavoritePost.mockResolvedValue(refused(404))
    vi.mocked(listMyFavorites).mockResolvedValue(listed(10, 1, 10))
    await click(remove(11))

    expect(onWentOffline).toHaveBeenCalledOnce()
    expect(screen.queryByRole('link', { name: '第 11 篇' })).toBeNull()
    expect(screen.queryByText(/已取消收藏/)).toBeNull()
    expect(screen.queryByText('没有保存成功')).toBeNull()
    expect(screen.getByRole('heading', { name: '我的收藏' })).toHaveFocus()
  })

  it('取消时文章刚下线 / 说明原因，不带标题；列表空了也保留，点别的取消时清掉', async () => {
    vi.mocked(listMyFavorites).mockResolvedValue(listed(2, 1, 2))
    await open()
    unfavoritePost.mockResolvedValueOnce(refused(404))
    vi.mocked(listMyFavorites).mockResolvedValue(listed(1, 1, 1))
    await click(remove(2))

    const why = screen.getByText('这篇文章已下线')
    expect(why.closest('[role="status"]')).not.toBeNull()
    expect(why).toHaveTextContent(/^这篇文章已下线$/)

    vi.mocked(listMyFavorites).mockResolvedValue(listed(0, 1, 0))
    await click(remove(1))
    expect(screen.queryByText('这篇文章已下线')).toBeNull()
    expect(screen.getByText('还没有收藏')).toBeInTheDocument()
  })

  it('取消时最后一篇刚下线 / 列表空了说明仍在', async () => {
    vi.mocked(listMyFavorites).mockResolvedValue(listed(1, 1, 1))
    await open(1, 'en')
    unfavoritePost.mockResolvedValue(refused(404))
    vi.mocked(listMyFavorites).mockResolvedValue(listed(0, 1, 0))
    await click(screen.getByRole('button', { name: 'Remove: 第 1 篇' }))

    expect(screen.getByText('No favorites yet')).toBeInTheDocument()
    expect(screen.getByText('This post has been taken offline')).toBeInTheDocument()
  })

  it('各处列表中英混排 / 标题标明各自文章的语言，取消后的提示里也是', async () => {
    const english = { ...post(2), title: 'Second', language: 'en' }
    // An answer from an older API says no language: Chinese, as on the article page.
    const older = { ...post(1), language: undefined }
    vi.mocked(listMyFavorites).mockResolvedValue(
      ok({ items: [post(3), english, older], page: 1, pageSize: 10, total: 3 }),
    )
    await open(1, 'en')
    expect(titles().map((title) => title.lang)).toEqual(['zh-CN', 'en', 'zh-CN'])

    await click(screen.getByRole('button', { name: 'Remove: Second' }))
    const removed = () => within(screen.getByText('Removed from favorites:'))
    expect(removed().getByText('Second')).toHaveAttribute('lang', 'en')

    await click(screen.getByRole('button', { name: 'Remove: 第 1 篇' }))
    expect(removed().getByText('第 1 篇')).toHaveAttribute('lang', 'zh-CN')
  })

  it('英文界面', async () => {
    vi.mocked(listMyFavorites).mockResolvedValue(listed(0, 1, 0))
    await open(1, 'en')

    expect(screen.getByRole('heading', { name: 'My favorites' })).toBeInTheDocument()
    expect(screen.getByText('No favorites yet')).toBeInTheDocument()
  })
})
