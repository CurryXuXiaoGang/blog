import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getMyReactions, getPostLikes, setReaction } from '@/lib/api-client'
import { LanguageProvider } from '@/lib/i18n/LanguageProvider'
import ReactionBar from './ReactionBar'

vi.mock('@/lib/api-client', () => ({
  getPostLikes: vi.fn(),
  getMyReactions: vi.fn(),
  setReaction: vi.fn(),
}))

const account = vi.hoisted(() => ({ entry: 'signed-in', authUrl: 'https://auth.example.test' }))
vi.mock('@/lib/account/AccountEntryProvider', () => ({ useAccountEntry: () => account }))

/** The buttons' chunk, which can fail to arrive. */
const chunk = vi.hoisted(() => ({ lost: false }))
vi.mock('./ReactionButtons', async (importOriginal) => {
  const { default: Buttons } = await importOriginal<typeof import('./ReactionButtons')>()
  return {
    get default() {
      if (chunk.lost) throw new TypeError('Failed to fetch dynamically imported module')
      return Buttons
    },
  }
})

const READS = { likes: getPostLikes, own: getMyReactions }
// One endpoint does all four writes; each gets a fake of its own, picked by what the body asks.
type Write = (options: Parameters<typeof setReaction>[0]) => Promise<never>
const likePost = vi.fn<Write>()
const unlikePost = vi.fn<Write>()
const favoritePost = vi.fn<Write>()
const unfavoritePost = vi.fn<Write>()
const WRITES = { likePost, unlikePost, favoritePost, unfavoritePost }
const BY_BODY = {
  like: { true: likePost, false: unlikePost },
  favorite: { true: favoritePost, false: unfavoritePost },
}

const ok = (data: object) => ({ data, response: new Response(null, { status: 200 }) }) as never
const refused = (status: number, body: object = {}) =>
  ({ error: { status, ...body }, response: new Response(null, { status }) }) as never
const own = (liked: boolean, favorited = false) => ok({ liked, favorited })

/** An answer given when the test says so. */
function later() {
  let give!: (answer: never) => void
  const answer = new Promise<never>((resolve) => (give = resolve))
  return { answer: answer as never, give: (value: never) => act(async () => give(value)) }
}

/** What the login service answers to a renewal. */
function renewal(status: number) {
  const fetch = vi.fn(async () => new Response(null, { status }))
  vi.stubGlobal('fetch', fetch)
  return fetch
}

async function open(lang: 'zh' | 'en' = 'zh') {
  const page = render(
    <LanguageProvider initialLang={lang}>
      <ReactionBar slug="a" />
    </LanguageProvider>,
  )
  // The buttons are a chunk of their own.
  await act(() => vi.dynamicImportSettled())
  return page
}

/** Back to the page, as the browser kept it. */
const restore = () =>
  act(async () => {
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))
  })

const like = () => screen.getByRole('button', { name: /^点赞/ })
const favorite = () => screen.getByRole('button', { name: '收藏' })
const click = (button: HTMLElement) => act(async () => void fireEvent.click(button))

function expectLike(pressed: boolean, count: number): void {
  expect(like()).toHaveAttribute('aria-pressed', String(pressed))
  expect(like()).toHaveTextContent(`点赞 ${count}`)
}

beforeEach(() => {
  chunk.lost = false
  account.entry = 'signed-in'
  for (const call of Object.values(READS)) vi.mocked(call).mockReset()
  for (const call of Object.values(WRITES)) call.mockReset()
  vi.mocked(setReaction)
    .mockReset()
    .mockImplementation((options) => {
      const { kind, on } = options.body
      return BY_BODY[kind][`${on}`](options) as never
    })
  vi.mocked(getPostLikes).mockResolvedValue(ok({ likes: 3 }))
  vi.mocked(getMyReactions).mockResolvedValue(own(false))
  for (const call of Object.values(WRITES)) call.mockResolvedValue(own(false))
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('登录读者可以点赞和取消', () => {
  it('点赞与取消 / 3 变 4，再点一次回到 3', async () => {
    await open()
    expectLike(false, 3)

    await click(like())
    expectLike(true, 4)
    expect(setReaction).toHaveBeenCalledExactlyOnceWith({
      baseUrl: '',
      signal: expect.any(AbortSignal),
      body: { slug: 'a', kind: 'like', on: true },
    })

    await click(like())
    expectLike(false, 3)
    expect(unlikePost).toHaveBeenCalledTimes(1)
  })

  it('点赞与取消 / 已赞过的读者：数字已含自己的赞，取消后减 1', async () => {
    vi.mocked(getMyReactions).mockResolvedValue(own(true))
    await open()
    expectLike(true, 3)

    await click(like())
    expectLike(false, 2)
  })

  it('点赞与取消 / 请求返回之前就显示已赞', async () => {
    const put = later()
    likePost.mockReturnValue(put.answer)
    await open()
    await click(like())
    expectLike(true, 4)

    await put.give(own(true))
    expectLike(true, 4)
  })

  it.each([
    ['其实已赞过：不多算一个，也不再发', true, 3, 0],
    ['还没赞过：加 1', false, 4, 1],
  ])('点赞与取消 / 本人状态晚到时先点了点赞，%s', async (_, liked, count, sent) => {
    const read = later()
    vi.mocked(getMyReactions).mockReturnValue(read.answer)
    await open()
    await click(like())
    expectLike(true, 3)
    expect(likePost).not.toHaveBeenCalled()

    await read.give(own(liked))
    expectLike(true, count)
    expect(likePost).toHaveBeenCalledTimes(sent)
    expect(getMyReactions).toHaveBeenCalledTimes(1)
  })

  it('test_连点两次__以最后一次为准', async () => {
    const put = later()
    likePost.mockReturnValue(put.answer)
    await open()
    await click(like())
    await click(like())
    expectLike(false, 3)
    // One at a time: the second waits for the first.
    expect(unlikePost).not.toHaveBeenCalled()

    await put.give(own(true))
    expect(unlikePost).toHaveBeenCalledTimes(1)
    expectLike(false, 3)
  })

  it('test_连点三次__只发一次点赞', async () => {
    const put = later()
    likePost.mockReturnValue(put.answer)
    await open()
    for (let i = 0; i < 3; i += 1) await click(like())
    await put.give(own(true))

    expectLike(true, 4)
    expect(likePost).toHaveBeenCalledTimes(1)
    expect(unlikePost).not.toHaveBeenCalled()
  })

  it('连点两次 / 第一次没有回音，仍把最后的意图发出去', async () => {
    const put = later()
    likePost.mockReturnValue(put.answer)
    await open()
    await click(like())
    await click(like())
    // It may have been saved all the same.
    await put.give({ error: new TypeError('x') } as never)

    expect(unlikePost).toHaveBeenCalledTimes(1)
    expectLike(false, 3)
    expect(screen.queryByText('没有保存成功')).toBeNull()
  })

  it('保存失败 / 点赞没有回音、取消也失败：重试仍把取消发出去', async () => {
    const put = later()
    likePost.mockReturnValue(put.answer)
    unlikePost.mockResolvedValueOnce(refused(500))
    await open()
    await click(like())
    await click(like())
    // The like may have been saved, so "not liked" is only what was known before.
    await put.give({ error: new TypeError('x') } as never)
    expect(screen.getByText('没有保存成功')).toBeInTheDocument()

    await click(screen.getByRole('button', { name: '重试' }))
    expect(unlikePost).toHaveBeenCalledTimes(2)
    expectLike(false, 3)
    expect(screen.queryByText('没有保存成功')).toBeNull()
  })

  it('test_保存失败__回到点击前并给重试', async () => {
    likePost.mockResolvedValueOnce(refused(500))
    await open()
    await click(like())

    expectLike(false, 3)
    expect(screen.getByRole('status')).toHaveTextContent('没有保存成功')

    await click(screen.getByRole('button', { name: '重试' }))
    expectLike(true, 4)
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    // The retry button is gone; the keyboard goes on from the button it was about.
    expect(like()).toHaveFocus()
  })

  it('保存失败 / 取消点赞失败：仍是已赞', async () => {
    vi.mocked(getMyReactions).mockResolvedValue(own(true))
    unlikePost.mockResolvedValue(refused(500))
    await open()
    await click(like())

    expectLike(true, 3)
    expect(screen.getByText('没有保存成功')).toBeInTheDocument()
  })

  it('英文界面', async () => {
    likePost.mockResolvedValue(refused(500))
    await open('en')
    await click(screen.getByRole('button', { name: 'Like 3' }))

    expect(screen.getByRole('status')).toHaveTextContent('That was not saved')
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })
})

describe('未登录点赞收藏时提示登录', () => {
  it('打开文章页不请求本人状态，也不续期', async () => {
    account.entry = 'signed-out'
    const fetch = renewal(401)
    await open()

    expectLike(false, 3)
    expect(getMyReactions).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
  })

  it.each([
    ['点赞', like],
    ['收藏', favorite],
  ])('未登录点赞 / 点「%s」：提示与登录链接，数字不变', async (_, button) => {
    account.entry = 'signed-out'
    renewal(401)
    vi.mocked(getMyReactions).mockResolvedValue(refused(401))
    await open()
    await click(button())

    expect(screen.getByRole('status')).toHaveTextContent('登录后才能点赞和收藏')
    expect(screen.getByRole('link', { name: '登录' })).toHaveAttribute(
      'href',
      `https://auth.example.test/login?next=${encodeURIComponent(window.location.href)}`,
    )
    expect(screen.queryByRole('button', { name: '重试' })).toBeNull()
    expectLike(false, 3)
    expect(favorite()).toHaveAttribute('aria-pressed', 'false')
    for (const call of Object.values(WRITES)) expect(call).not.toHaveBeenCalled()
  })

  it('未登录点赞 / 等身份确认时不先显示已赞', async () => {
    account.entry = 'signed-out'
    const read = later()
    vi.mocked(getMyReactions).mockReturnValue(read.answer)
    await open()
    await click(like())

    expectLike(false, 3)
  })

  it('登录服务不可达 / 点「收藏」：可以重试，没有登录链接', async () => {
    account.entry = 'signed-out'
    renewal(503)
    vi.mocked(getMyReactions).mockResolvedValueOnce(refused(401))
    await open()
    await click(favorite())

    expect(screen.getByRole('status')).toHaveTextContent('暂时无法确认身份')
    expect(screen.queryByRole('link', { name: '登录' })).toBeNull()

    await click(screen.getByRole('button', { name: '重试' }))
    expect(favorite()).toHaveAttribute('aria-pressed', 'true')
    expect(favoritePost).toHaveBeenCalledTimes(1)
  })
})

describe('收藏只有本人可见', () => {
  it('收藏一篇 / 已收藏状态与「查看我的收藏」，取消后消失', async () => {
    await open()
    expect(screen.queryByRole('link', { name: '查看我的收藏' })).toBeNull()

    await click(favorite())
    expect(favorite()).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('link', { name: '查看我的收藏' })).toHaveAttribute('href', '/me')
    // No number of favorites, and the likes are left alone.
    expect(favorite()).toHaveTextContent(/^收藏$/)
    expectLike(false, 3)

    await click(favorite())
    expect(unfavoritePost).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('link', { name: '查看我的收藏' })).toBeNull()
  })

  it('收藏一篇 / 从后退缓存恢复时重新读取：可能换了人', async () => {
    vi.mocked(getMyReactions).mockResolvedValueOnce(own(true, true))
    await open()
    expect(favorite()).toHaveAttribute('aria-pressed', 'true')

    const read = later()
    vi.mocked(getPostLikes).mockReturnValue(read.answer)
    await restore()
    // Nothing of the reader before is left to see or click while it is read.
    expect(screen.queryByRole('button')).toBeNull()

    await read.give(ok({ likes: 3 }))
    await act(() => vi.dynamicImportSettled())

    expect(favorite()).toHaveAttribute('aria-pressed', 'false')
    expectLike(false, 3)
  })
})

describe('点赞收藏的频率限制', () => {
  it.each([
    [30, '30 秒'],
    [90, '2 分钟'],
    [7200, '2 小时'],
  ])('超过每分钟次数 / 剩 %i 秒：显示「操作太频繁」，状态不变', async (seconds, wait) => {
    likePost.mockResolvedValue(refused(429, { code: 'reactions_busy', retryAfterSeconds: seconds }))
    await open()
    await click(like())

    expect(screen.getByRole('status')).toHaveTextContent(`操作太频繁，请在 ${wait}后再试`)
    expectLike(false, 3)
  })

  it('过后恢复 / 时间到了提示消失，再点成功', async () => {
    likePost.mockResolvedValueOnce(refused(429, { retryAfterSeconds: 30 }))
    await open()
    vi.useFakeTimers()
    await click(like())
    await act(() => vi.advanceTimersByTimeAsync(29_999))
    expect(screen.getByText(/操作太频繁/)).toBeInTheDocument()

    await act(() => vi.advanceTimersByTimeAsync(1))
    expect(screen.queryByText(/操作太频繁/)).toBeNull()
    await click(like())
    expectLike(true, 4)
  })

  it.each([
    ['点赞', like, likePost],
    ['收藏', favorite, favoritePost],
  ])(
    '超过每分钟次数 / 点「%s」被限：两个按钮都不可用并说明原因，到时间才恢复',
    async (_, button, call) => {
      call.mockResolvedValueOnce(refused(429, { retryAfterSeconds: 30 }))
      await open()
      for (const each of [like(), favorite()]) {
        expect(each).toHaveAttribute('aria-disabled', 'false')
        expect(each).not.toHaveAccessibleDescription()
      }
      vi.useFakeTimers()
      await click(button())
      await act(() => vi.advanceTimersByTimeAsync(29_999))

      for (const each of [like(), favorite()]) {
        expect(each).toHaveAttribute('aria-disabled', 'true')
        expect(each).toHaveAccessibleDescription('操作太频繁，请在 30 秒后再试')
        await click(each)
        expect(each).toHaveAttribute('aria-pressed', 'false')
      }
      expect(likePost.mock.calls.length + favoritePost.mock.calls.length).toBe(1)
      expect(screen.getByRole('status')).toHaveTextContent('操作太频繁')

      await act(() => vi.advanceTimersByTimeAsync(1))
      for (const each of [like(), favorite()]) {
        expect(each).toHaveAttribute('aria-disabled', 'false')
        await click(each)
        expect(each).toHaveAttribute('aria-pressed', 'true')
      }
    },
  )

  it('超过每分钟次数 / 被限时另一个按钮的请求才失败：仍要等', async () => {
    const put = later()
    favoritePost.mockReturnValue(put.answer)
    likePost.mockResolvedValue(refused(429, { retryAfterSeconds: 30 }))
    await open()
    await click(favorite())
    await click(like())
    await put.give(refused(500))

    expect(screen.getByRole('status')).toHaveTextContent('操作太频繁')
    expect(favorite()).toHaveAttribute('aria-disabled', 'true')
    expect(favorite()).toHaveAttribute('aria-pressed', 'false')
  })

  it('超过每分钟次数 / 等回音时又点了一次：被限后不再发', async () => {
    const put = later()
    vi.mocked(getMyReactions).mockResolvedValue(own(true))
    unlikePost.mockReturnValue(put.answer)
    await open()
    await click(like())
    await click(like())
    await put.give(refused(429, { retryAfterSeconds: 30 }))

    expect(likePost).not.toHaveBeenCalled()
    expect(like()).toHaveAttribute('aria-disabled', 'true')
    expectLike(true, 3)
  })
})

describe('点赞收藏默认关闭', () => {
  it('默认关闭 / 读取 404：什么都不显示，不请求本人状态', async () => {
    vi.mocked(getPostLikes).mockResolvedValue(refused(404))
    const { container } = await open()

    expect(container).toBeEmptyDOMElement()
    expect(getMyReactions).not.toHaveBeenCalled()
  })

  it('打开开关 / 显示点赞与收藏按钮', async () => {
    await open()

    expect(like()).toBeInTheDocument()
    expect(favorite()).toBeInTheDocument()
    expect(getPostLikes).toHaveBeenCalledExactlyOnceWith({
      path: { slug: 'a' },
      signal: expect.any(AbortSignal),
    })
  })

  it.each([
    ['500', refused(500)],
    ['网络错误或超时', { error: new TypeError('x') } as never],
  ])('默认关闭 / 第一次读取遇到 %s：不知道有没有打开，什么都不显示', async (_, answer) => {
    vi.mocked(getPostLikes).mockResolvedValue(answer)
    const { container } = await open()

    expect(container).toBeEmptyDOMElement()
    expect(getMyReactions).not.toHaveBeenCalled()

    // Coming back to the page proves no more than opening it.
    await restore()
    expect(getPostLikes).toHaveBeenCalledTimes(2)
    expect(container).toBeEmptyDOMElement()
  })

  it('打开开关 / 按钮的脚本没有下载到：就地提示，重试后显示按钮', async () => {
    chunk.lost = true
    await open()
    expect(screen.getByRole('status')).toHaveTextContent('暂时读不出来')
    expect(screen.queryByRole('button', { name: /点赞/ })).toBeNull()

    chunk.lost = false
    await click(screen.getByRole('button', { name: '重试' }))
    await act(() => vi.dynamicImportSettled())
    expectLike(false, 3)
    expect(screen.queryByText('暂时读不出来')).toBeNull()
  })

  it('打开开关 / 从后退缓存恢复后读取失败：就地提示，重试后显示按钮', async () => {
    await open()
    vi.mocked(getPostLikes).mockResolvedValueOnce(refused(500)).mockResolvedValueOnce(refused(500))
    await restore()
    expect(screen.getByRole('status')).toHaveTextContent('暂时读不出来')

    // Failing again keeps the notice.
    await click(screen.getByRole('button', { name: '重试' }))
    expect(screen.getByRole('status')).toHaveTextContent('暂时读不出来')

    await click(screen.getByRole('button', { name: '重试' }))
    await act(() => vi.dynamicImportSettled())
    expectLike(false, 3)
  })

  it('默认关闭 / 打开过的页面恢复时已关闭：什么都不显示，之后读取失败也不提示', async () => {
    const { container } = await open()
    vi.mocked(getPostLikes).mockResolvedValueOnce(refused(404)).mockResolvedValue(refused(500))
    await restore()
    expect(container).toBeEmptyDOMElement()

    await restore()
    expect(getPostLikes).toHaveBeenCalledTimes(3)
    expect(container).toBeEmptyDOMElement()
  })
})
