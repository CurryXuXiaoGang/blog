import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cancelOfflineReaction, listMyOfflineReactions } from '@/lib/api-client'
import { LanguageProvider } from '@/lib/i18n/LanguageProvider'
import { OfflineReactions } from './index'

vi.mock('@/lib/api-client', () => ({
  listMyOfflineReactions: vi.fn(),
  cancelOfflineReaction: vi.fn(),
}))
vi.mock('@/lib/account/AccountEntryProvider', () => ({
  useAccountEntry: () => ({ entry: 'pending', authUrl: 'https://auth.example.test' }),
}))

const ok = (data?: object) => ({ data, response: new Response(null, { status: 200 }) }) as never
const refused = (status: number, body: object = {}) =>
  ({ error: { status, ...body }, response: new Response(null, { status }) }) as never

const AT = '2026-12-30T18:00:00.123456Z'
const reaction = (kind: 'like' | 'favorite', reactedAt = AT) => ({ kind, reactedAt })
const listed = (items: object[], total = items.length, page = 1) =>
  ok({ items, page, pageSize: 50, total })
/** One post, liked and favorited at one moment: the kind tells them apart. */
const both = () => listed([reaction('like'), reaction('favorite')])

const onSignedOut = vi.fn()

// One endpoint cancels both kinds; each gets a fake of its own, picked by the body.
type Cancel = (options: Parameters<typeof cancelOfflineReaction>[0]) => Promise<never>
const removeOfflineLike = vi.fn<Cancel>()
const removeOfflineFavorite = vi.fn<Cancel>()

async function open(lang: 'zh' | 'en' = 'zh') {
  const view = render(
    <LanguageProvider initialLang={lang}>
      <OfflineReactions onSignedOut={onSignedOut} />
    </LanguageProvider>,
  )
  await act(async () => {})
  return view
}

const click = (button: HTMLElement) => act(async () => void fireEvent.click(button))
const items = () => screen.queryAllByRole('listitem')
const button = (name: string) => screen.getByRole('button', { name })
const heading = () => screen.getByRole('heading', { level: 2, name: '已下线文章的点赞和收藏' })

beforeEach(() => {
  onSignedOut.mockReset()
  vi.mocked(listMyOfflineReactions).mockReset().mockResolvedValue(both())
  removeOfflineLike.mockReset().mockResolvedValue(ok())
  removeOfflineFavorite.mockReset().mockResolvedValue(ok())
  vi.mocked(cancelOfflineReaction)
    .mockReset()
    .mockImplementation((options) => {
      const byKind = { like: removeOfflineLike, favorite: removeOfflineFavorite }
      return byKind[options.body.kind](options) as never
    })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('下线文章的点赞收藏', () => {
  it('列出下线文章上的记录 / 两条，各有日期和取消按钮，没有链接', async () => {
    await open()

    expect(listMyOfflineReactions).toHaveBeenCalledExactlyOnceWith({
      baseUrl: '',
      signal: expect.any(AbortSignal),
      query: { page: 1, page_size: 50 },
    })
    expect(heading()).toBeInTheDocument()
    expect(items()).toHaveLength(2)
    // The date is Shanghai's.
    expect(items()[0]).toHaveTextContent('这篇文章已下线')
    expect(items()[0]).toHaveTextContent('点赞于 2026-12-31')
    expect(items()[1]).toHaveTextContent('收藏于 2026-12-31')
    expect(button('取消点赞')).toHaveAccessibleDescription(/这篇文章已下线.*点赞于 2026-12-31/)
    expect(button('取消收藏')).toHaveAccessibleDescription(/这篇文章已下线.*收藏于 2026-12-31/)
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('单独取消一条 / 该条消失并显示「已取消点赞」，另一条仍在，焦点在标题', async () => {
    await open()
    await click(button('取消点赞'))

    expect(cancelOfflineReaction).toHaveBeenCalledExactlyOnceWith({
      baseUrl: '',
      signal: expect.any(AbortSignal),
      body: { kind: 'like', reactedAt: AT },
    })
    expect(removeOfflineFavorite).not.toHaveBeenCalled()
    expect(items()).toHaveLength(1)
    expect(within(items()[0]!).getByRole('button')).toHaveTextContent('取消收藏')
    expect(screen.getByText('已取消点赞').closest('[role="status"]')).not.toBeNull()
    expect(heading()).toHaveFocus()

    // The last one: the title and the word about it stay.
    await click(button('取消收藏'))
    expect(removeOfflineFavorite).toHaveBeenCalledOnce()
    expect(items()).toHaveLength(0)
    expect(screen.getByText('已取消收藏')).toBeInTheDocument()
    expect(heading()).toHaveFocus()
  })

  it('取消进行中 / 不接第二次点击', async () => {
    await open()
    removeOfflineLike.mockReturnValue(new Promise(() => {}) as never)
    await click(button('取消点赞'))
    await click(button('取消点赞'))
    await click(button('取消收藏'))

    expect(removeOfflineLike).toHaveBeenCalledOnce()
    expect(removeOfflineFavorite).not.toHaveBeenCalled()
    expect(button('取消收藏')).toHaveAttribute('aria-disabled', 'true')
  })

  const many = Array.from({ length: 51 }, (_, i) =>
    reaction('like', `2026-12-30T18:00:00.${String(i).padStart(6, '0')}Z`),
  )

  it('超过 10 条 / 51 条分两页取完', async () => {
    vi.mocked(listMyOfflineReactions)
      .mockResolvedValueOnce(listed(many.slice(0, 50), 51))
      .mockResolvedValueOnce(listed(many.slice(50), 51, 2))
    await open()

    expect(listMyOfflineReactions).toHaveBeenCalledTimes(2)
    expect(vi.mocked(listMyOfflineReactions).mock.calls[1]![0]!.query).toEqual({
      page: 2,
      page_size: 50,
    })
    expect(items()).toHaveLength(51)
  })

  it('取页中途又有文章下线 / 重复的记录只列一次', async () => {
    vi.mocked(listMyOfflineReactions)
      .mockResolvedValueOnce(listed(many.slice(0, 50), 51))
      // A newer record pushed the 50th onto the second page.
      .mockResolvedValueOnce(listed(many.slice(49), 52, 2))
    await open()

    expect(items()).toHaveLength(51)
  })

  it('取页中途记录变少 / 空页就停', async () => {
    vi.mocked(listMyOfflineReactions)
      .mockResolvedValueOnce(listed(many.slice(0, 50), 51))
      .mockResolvedValueOnce(listed([], 50, 2))
    await open()

    expect(listMyOfflineReactions).toHaveBeenCalledTimes(2)
    expect(items()).toHaveLength(50)
  })

  it('读取中途卸载 / 不再请求后面的页', async () => {
    let give!: (answer: never) => void
    vi.mocked(listMyOfflineReactions).mockReturnValue(
      new Promise((resolve) => (give = resolve)) as never,
    )
    const { unmount } = await open()
    unmount()
    await act(async () => give(listed(many.slice(0, 50), 51)))

    expect(listMyOfflineReactions).toHaveBeenCalledOnce()
  })

  it('没有下线记录 / 不渲染任何内容', async () => {
    vi.mocked(listMyOfflineReactions).mockResolvedValue(listed([]))
    const { container } = await open()
    expect(container).toBeEmptyDOMElement()
  })

  it('开关关闭 404 / 不渲染', async () => {
    vi.mocked(listMyOfflineReactions).mockResolvedValue(refused(404))
    const { container } = await open()
    expect(container).toBeEmptyDOMElement()
    expect(onSignedOut).not.toHaveBeenCalled()
  })

  it('未登录 / onSignedOut', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 401 })),
    )
    vi.mocked(listMyOfflineReactions).mockResolvedValue(refused(401))
    const { container } = await open()

    expect(onSignedOut).toHaveBeenCalledOnce()
    expect(container).toBeEmptyDOMElement()
  })

  it('取消时登录已失效 / onSignedOut', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 401 })),
    )
    await open()
    removeOfflineLike.mockResolvedValue(refused(401))
    await click(button('取消点赞'))

    expect(onSignedOut).toHaveBeenCalledOnce()
  })

  it('取消失败 / 条目仍在，「没有保存成功」与「重试」，重试后消失', async () => {
    await open()
    removeOfflineLike.mockResolvedValueOnce(refused(500))
    await click(button('取消点赞'))
    expect(items()).toHaveLength(2)
    expect(within(items()[0]!).getByText('没有保存成功')).toBeInTheDocument()

    let give!: (answer: never) => void
    removeOfflineLike.mockReturnValue(new Promise((resolve) => (give = resolve)) as never)
    await click(button('重试'))
    expect(button('取消点赞')).toHaveFocus()
    await act(async () => give(ok()))

    expect(items()).toHaveLength(1)
    expect(screen.queryByText('没有保存成功')).toBeNull()
  })

  it('超过次数 / 「操作太频繁」且按钮不可用', async () => {
    await open()
    removeOfflineLike.mockResolvedValueOnce(refused(429, { retryAfterSeconds: 30 }))
    vi.useFakeTimers()
    await click(button('取消点赞'))

    for (const name of ['取消点赞', '取消收藏']) {
      expect(button(name)).toHaveAttribute('aria-disabled', 'true')
      expect(button(name)).toHaveAccessibleDescription(/操作太频繁，请在 30 秒后再试/)
      await click(button(name))
    }
    expect(removeOfflineLike).toHaveBeenCalledOnce()
    expect(removeOfflineFavorite).not.toHaveBeenCalled()

    await act(() => vi.advanceTimersByTimeAsync(30_000))
    expect(button('取消收藏')).toHaveAttribute('aria-disabled', 'false')
  })

  it('读取失败 / 「暂时读不出来」与「重试」', async () => {
    // The second page: any page failing is a failed read.
    vi.mocked(listMyOfflineReactions)
      .mockResolvedValueOnce(listed(many.slice(0, 50), 51))
      .mockResolvedValueOnce(refused(500))
    await open()
    expect(screen.getByRole('status')).toHaveTextContent('暂时读不出来')
    expect(items()).toHaveLength(0)

    vi.mocked(listMyOfflineReactions).mockResolvedValue(both())
    await click(button('重试'))
    expect(items()).toHaveLength(2)
    expect(screen.queryByText('暂时读不出来')).toBeNull()
    expect(heading()).toHaveFocus()
  })

  it('读取超过 1 秒才显示「正在读取」', async () => {
    vi.useFakeTimers()
    vi.mocked(listMyOfflineReactions).mockReturnValue(new Promise(() => {}) as never)
    const { container } = await open()
    await act(() => vi.advanceTimersByTimeAsync(999))
    expect(container).toBeEmptyDOMElement()

    await act(() => vi.advanceTimersByTimeAsync(1))
    expect(screen.getByText('正在读取')).toBeInTheDocument()
  })

  it('英文 / 标题与按钮为英文', async () => {
    await open('en')

    expect(
      screen.getByRole('heading', { name: 'Likes and favorites on posts taken offline' }),
    ).toBeInTheDocument()
    expect(items()[0]).toHaveTextContent('This post has been taken offline')
    expect(items()[0]).toHaveTextContent('Liked on 2026-12-31')
    await click(button('Unlike'))
    expect(screen.getByText('Like removed')).toBeInTheDocument()
    await click(button('Remove'))
    expect(screen.getByText('Removed from favorites')).toBeInTheDocument()
  })
})
