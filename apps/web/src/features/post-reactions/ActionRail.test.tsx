import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getMyReactions, getPostLikes, setReaction } from '@/lib/api-client'
import { LanguageProvider, useI18n } from '@/lib/i18n/LanguageProvider'
import ActionRail from './ActionRail'
import { opened } from './ReactionButtons'

vi.mock('@/lib/api-client', () => ({
  getPostLikes: vi.fn(),
  getMyReactions: vi.fn(),
  setReaction: vi.fn(),
}))

const account = vi.hoisted(() => ({ entry: 'signed-in', authUrl: 'https://auth.example.test' }))
vi.mock('@/lib/account/AccountEntryProvider', () => ({ useAccountEntry: () => account }))

/** The buttons' chunk, which can fail to arrive. */
const chunk = vi.hoisted(() => ({ lost: false, asked: 0 }))
vi.mock('./ReactionButtons', async (importOriginal) => {
  const { default: Buttons, opened } = await importOriginal<typeof import('./ReactionButtons')>()
  return {
    opened,
    get default() {
      chunk.asked += 1
      if (chunk.lost) throw new TypeError('Failed to fetch dynamically imported module')
      return Buttons
    },
  }
})

const shareChunk = vi.hoisted(() => ({ lost: false }))
vi.mock('./ShareAction', async (importOriginal) => {
  const { default: Share } = await importOriginal<typeof import('./ShareAction')>()
  return {
    get default() {
      if (shareChunk.lost) throw new TypeError('Failed to fetch dynamically imported module')
      return Share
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

const rail = (lang: 'zh' | 'en' = 'zh', likes: number | null = 3) => (
  <LanguageProvider initialLang={lang}>
    <ActionRail slug="a" likes={likes} url="https://blog.example.test/posts/a/" title="甲" />
  </LanguageProvider>
)

/** The buttons' chunk arrives after the rail is drawn. */
const arrive = () => act(() => vi.dynamicImportSettled())

async function open(lang: 'zh' | 'en' = 'zh', likes: number | null = 3) {
  const page = render(rail(lang, likes))
  await arrive()
  return page
}

/** Back to the page, as the browser kept it. */
const restore = () =>
  act(async () => {
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))
  })

const like = () => screen.getByRole('button', { name: /^点赞/ })
const favorite = () => screen.getByRole('button', { name: '收藏' })
const share = () => screen.getByRole('button', { name: '分享' })
const click = (button: HTMLElement) => act(async () => void fireEvent.click(button))
const tip = () => screen.getAllByRole('status')[0]!
const actions = () =>
  within(screen.getByRole('group'))
    .getAllByRole('button')
    .filter((button) => button.hasAttribute('data-action'))

function expectNames(buttons: Element[], names: string[]): void {
  expect(buttons).toHaveLength(names.length)
  buttons.forEach((button, i) => expect(button).toHaveAccessibleName(names[i]!))
}

function expectLike(pressed: boolean, count: number): void {
  expect(like()).toHaveAttribute('aria-pressed', String(pressed))
  expect(like()).toHaveAccessibleName(`点赞 ${count.toLocaleString('en-US')}`)
}

beforeEach(() => {
  // Each test is a new document.
  opened.clear()
  chunk.lost = false
  chunk.asked = 0
  shareChunk.lost = false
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
  // The choice of language is remembered in a cookie.
  for (const cookie of document.cookie.split('; ')) {
    document.cookie = `${cookie.split('=')[0]}=; Path=/; Max-Age=0`
  }
  window.history.replaceState(null, '', '/')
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
    expect(tip()).toHaveTextContent('没有保存成功')

    await click(screen.getByRole('button', { name: '重试' }))
    expectLike(true, 4)
    expect(tip()).toBeEmptyDOMElement()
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

    expect(tip()).toHaveTextContent('That was not saved')
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })
})

describe('站内离开再返回', () => {
  // The router gives the page back with the number it first came with.
  it.each([
    ['赞过后返回：仍算上自己的赞', true, 4],
    ['取消赞后返回：不再算自己的赞', false, 3],
  ])('点赞与取消 / %s', async (_, liked, likes) => {
    const first = await open()
    expect(getPostLikes).not.toHaveBeenCalled()
    first.unmount()

    vi.mocked(getPostLikes).mockResolvedValue(ok({ likes }))
    vi.mocked(getMyReactions).mockResolvedValue(own(liked))
    await open('zh', liked ? 3 : 4)

    expect(getPostLikes).toHaveBeenCalledTimes(1)
    expectLike(liked, likes)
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
    window.history.replaceState(null, '', '/posts/a/?from=x&tag=1')
    await open()
    await click(button())

    expect(tip()).toHaveTextContent('登录后才能点赞和收藏')
    expect(screen.getByRole('link', { name: '登录' })).toHaveAttribute(
      'href',
      `https://auth.example.test/login?next=${encodeURIComponent(window.location.href)}`,
    )
    expect(window.location.href).toMatch(/\/posts\/a\/\?from=x&tag=1$/)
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

    expect(tip()).toHaveTextContent('暂时无法确认身份')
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
    expect(favorite()).toHaveAccessibleName('收藏')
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
    for (const button of [like(), favorite()]) {
      expect(button).toHaveAttribute('aria-disabled', 'true')
      expect(button).not.toHaveAttribute('aria-pressed')
    }
    expect(screen.queryByRole('link')).toBeNull()
    // Sharing does not depend on who is reading.
    expect(share()).toHaveAttribute('aria-disabled', 'false')
    await click(like())
    expect(setReaction).not.toHaveBeenCalled()

    await read.give(ok({ likes: 3 }))

    expect(favorite()).toHaveAttribute('aria-pressed', 'false')
    expectLike(false, 3)
  })

  it('收藏一篇 / 恢复时换了账号：按下状态是现在这位读者的，提示不留下', async () => {
    vi.mocked(getMyReactions).mockResolvedValueOnce(own(false))
    favoritePost.mockResolvedValue(own(false, true))
    await open()
    await click(like())
    await click(favorite())
    expectLike(true, 4)
    expect(screen.getByRole('link', { name: '查看我的收藏' })).toBeInTheDocument()

    vi.mocked(getPostLikes).mockResolvedValue(ok({ likes: 4 }))
    vi.mocked(getMyReactions).mockResolvedValue(own(false, true))
    await restore()

    expectLike(false, 4)
    expect(favorite()).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByRole('link', { name: '查看我的收藏' })).toBeNull()
  })

  it('收藏一篇 / 恢复时已退出登录：没有按下的按钮', async () => {
    vi.mocked(getMyReactions).mockResolvedValueOnce(own(true, true))
    await open()
    expectLike(true, 3)

    account.entry = 'signed-out'
    await restore()

    expectLike(false, 3)
    expect(favorite()).toHaveAttribute('aria-pressed', 'false')
    expect(getMyReactions).toHaveBeenCalledTimes(1)
  })

  it('收藏一篇 / 没登录的访客回到页面：读取期间和读取失败时点赞数仍在', async () => {
    account.entry = 'signed-out'
    await open()
    const read = later()
    vi.mocked(getPostLikes).mockReturnValue(read.answer)

    await restore()
    expect(like()).toHaveAccessibleName('点赞 3')

    await read.give(refused(500))
    expect(like()).toHaveAccessibleName('点赞 3')
    expect(like()).toHaveTextContent('3')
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

    expect(tip()).toHaveTextContent(`操作太频繁，请在 ${wait}后再试`)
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
        // The title repeats the name; only a notice would be pointed at.
        expect(each).not.toHaveAttribute('aria-describedby')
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
      expect(tip()).toHaveTextContent('操作太频繁')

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

    expect(tip()).toHaveTextContent('操作太频繁')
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
  it('默认关闭 / 读取 404：只有「分享」，没有数字，不下载按钮的脚本', async () => {
    const { container } = await open('zh', null)

    expectNames(actions(), ['分享'])
    expect(container).toHaveTextContent(/^分享$/)
    expect(chunk.asked).toBe(0)
    expect(getPostLikes).not.toHaveBeenCalled()
    expect(getMyReactions).not.toHaveBeenCalled()

    await restore()
    expect(getPostLikes).not.toHaveBeenCalled()
  })

  it('只有分享 / 分享的脚本到货前不可用，到货后可用', async () => {
    render(rail('zh', null))
    expectNames(actions(), ['分享'])
    expect(share()).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByRole('group')).not.toHaveTextContent('0')

    await arrive()
    expect(share()).toHaveAttribute('aria-disabled', 'false')
    expect(chunk.asked).toBe(0)
  })

  it.each([
    ['点赞收藏开着', 3],
    ['只有分享', null],
  ])('脚本没下来 / %s，分享的脚本没下载到：就地提示，重试后可用', async (_, likes) => {
    shareChunk.lost = true
    await open('zh', likes)
    expect(tip()).toHaveTextContent('暂时读不出来')
    expect(share()).toHaveAttribute('aria-disabled', 'true')

    shareChunk.lost = false
    await click(screen.getByRole('button', { name: '重试' }))
    await arrive()
    expect(share()).toHaveAttribute('aria-disabled', 'false')
    expect(screen.queryByText('暂时读不出来')).toBeNull()
    // The first button of the rail: the like, or the share where that is all there is.
    expect(likes === null ? share() : like()).toHaveFocus()
  })

  it('打开开关 / 显示点赞与收藏按钮', async () => {
    await open()

    expectNames(actions(), ['点赞 3', '收藏', '分享'])
    // The number came with the page.
    expect(getPostLikes).not.toHaveBeenCalled()
  })

  it('打开开关 / 按钮的脚本没有下载到：点赞数仍在，重试后可以点赞', async () => {
    chunk.lost = true
    await open()
    expect(tip()).toHaveTextContent('暂时读不出来')
    expect(like()).toHaveAccessibleName('点赞 3')
    expect(like()).toHaveTextContent('3')
    expect(like()).toHaveAttribute('aria-disabled', 'true')

    // Failing again keeps the notice.
    await click(screen.getByRole('button', { name: '重试' }))
    await arrive()
    expect(tip()).toHaveTextContent('暂时读不出来')

    chunk.lost = false
    await click(screen.getByRole('button', { name: '重试' }))
    await arrive()
    expectLike(false, 3)
    expect(screen.queryByText('暂时读不出来')).toBeNull()
    expect(like()).toHaveFocus()
    await click(like())
    expectLike(true, 4)
  })

  it.each([
    ['按 Esc', () => act(async () => void fireEvent.keyDown(document, { key: 'Escape' }))],
    ['点「关闭」', () => click(screen.getByRole('button', { name: '关闭' }))],
  ])('打开开关 / 脚本没下来的提示%s收起，点一下按钮再看到', async (_, close) => {
    chunk.lost = true
    await open()

    await close()
    expect(screen.getByText('暂时读不出来')).not.toBeVisible()
    expect(like()).toHaveFocus()

    await click(favorite())
    expect(screen.getByText('暂时读不出来')).toBeVisible()
  })

  it('英文界面 / 脚本没下来时切换语言：按钮和提示跟着换', async () => {
    chunk.lost = true
    function Switch() {
      const { setLang } = useI18n()
      return <button onClick={() => setLang('en')}>switch</button>
    }
    render(
      <LanguageProvider initialLang="zh">
        <Switch />
        <ActionRail slug="a" likes={3} url="https://blog.example.test/posts/a/" title="甲" />
      </LanguageProvider>,
    )
    await arrive()
    const shell = like()

    await click(screen.getByRole('button', { name: 'switch' }))

    expect(screen.getByRole('group', { name: 'Actions' })).toBeInTheDocument()
    expectNames(actions(), ['Like 3', 'Favorite', 'Share'])
    // The same button, so the keyboard keeps its place.
    expect(screen.getByRole('button', { name: 'Like 3' })).toBe(shell)
    expect(screen.getByText('This can’t be loaded right now')).toBeInTheDocument()
  })

  it('打开开关 / 从后退缓存恢复后读取失败：就地提示，重试后显示按钮', async () => {
    await open()
    vi.mocked(getPostLikes).mockResolvedValueOnce(refused(500)).mockResolvedValueOnce(refused(500))
    await restore()
    expect(tip()).toHaveTextContent('暂时读不出来')
    expect(like()).toHaveAccessibleName('点赞 3')
    expect(like()).toHaveAttribute('aria-disabled', 'true')

    // Failing again keeps the notice.
    await click(screen.getByRole('button', { name: '重试' }))
    expect(tip()).toHaveTextContent('暂时读不出来')

    await click(screen.getByRole('button', { name: '重试' }))
    expectLike(false, 3)
    expect(like()).toHaveAttribute('aria-disabled', 'false')
    expect(screen.queryByText('暂时读不出来')).toBeNull()
    expect(like()).toHaveFocus()
  })

  it('默认关闭 / 打开过的页面恢复时已关闭：只剩「分享」，之后读取失败也不提示', async () => {
    await open()
    vi.mocked(getPostLikes).mockResolvedValueOnce(refused(404)).mockResolvedValue(refused(500))
    await restore()
    expectNames(actions(), ['分享'])

    await restore()
    expect(getPostLikes).toHaveBeenCalledTimes(2)
    expectNames(actions(), ['分享'])
    expect(screen.queryByText('暂时读不出来')).toBeNull()
  })
})

describe('文章页互动栏', () => {
  it('打开时不跳 / 服务端标记里就有这组按钮和点赞数', () => {
    const page = document.createElement('div')
    page.innerHTML = renderToStaticMarkup(rail('zh', 46))

    const group = page.querySelector('[role="group"]')!
    expect(group).toHaveAttribute('aria-label', '互动')
    const buttons = [...group.querySelectorAll('button')]
    const names = ['点赞 46', '收藏', '分享']
    expectNames(buttons, names)
    for (const [index, button] of buttons.entries()) {
      // The hover text is hidden from a screen reader, which would say the name twice.
      expect(button.querySelector('span[title][aria-hidden="true"]:empty')).toHaveAttribute(
        'title',
        names[index],
      )
      expect(button).not.toHaveAttribute('title')
      expect(button).not.toHaveAttribute('aria-label')
      expect(button).toHaveAttribute('aria-disabled', 'true')
      expect(button).not.toHaveAttribute('aria-pressed')
      expect(button.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    }
    expect(buttons[0]).toHaveTextContent('46')
  })

  it('名字、状态与点击范围 / 按钮到货后每个名字只有一个，带按下状态', async () => {
    vi.mocked(getMyReactions).mockResolvedValue(own(true))
    await open()

    expect(screen.getByRole('group', { name: '互动' })).toBeInTheDocument()
    expectNames(actions(), ['点赞 3', '收藏', '分享'])
    expect(like()).toHaveAttribute('aria-pressed', 'true')
    expect(favorite()).toHaveAttribute('aria-pressed', 'false')
    expect(share()).not.toHaveAttribute('aria-pressed')
  })

  it.each([
    ['点赞', like],
    ['收藏', favorite],
    ['分享', share],
  ])('打开时不跳 / 焦点在外壳「%s」上时按钮到货：焦点还在它上面', async (_, button) => {
    render(rail())
    const shell = button()
    act(() => shell.focus())
    await arrive()

    expect(button()).toHaveFocus()
    expect(like()).toHaveAttribute('aria-disabled', 'false')
  })

  it('名字、状态与点击范围 / 上千的点赞数：看到短写法，读到完整数字', async () => {
    await open('zh', 1204)

    expect(like()).toHaveTextContent('1.2k')
    expect(like()).toHaveAccessibleName('点赞 1,204')
  })

  it.each([
    ['按 Esc', () => act(async () => void fireEvent.keyDown(document, { key: 'Escape' }))],
    ['点「关闭」', () => click(screen.getByRole('button', { name: '关闭' }))],
  ])('提示不推动内容 / %s 后提示收起，焦点回到「点赞」', async (_, close) => {
    account.entry = 'signed-out'
    renewal(401)
    vi.mocked(getMyReactions).mockResolvedValue(refused(401))
    await open()
    await click(like())
    expect(screen.getByText('登录后才能点赞和收藏')).toBeVisible()
    // The notice takes no focus.
    expect(screen.getByRole('link', { name: '登录' })).not.toHaveFocus()

    await close()

    expect(screen.getByText('登录后才能点赞和收藏')).not.toBeVisible()
    expect(screen.queryByRole('link', { name: '登录' })).toBeNull()
    expect(screen.queryByRole('button', { name: '关闭' })).toBeNull()
    expect(like()).toHaveFocus()

    // Another try tells it again.
    await click(like())
    expect(screen.getByText('登录后才能点赞和收藏')).toBeVisible()
  })

  it.each([
    ['点别处', (outside: HTMLElement) => act(async () => void fireEvent.pointerDown(outside))],
    ['焦点移到别处', (outside: HTMLElement) => act(async () => outside.focus())],
  ])('提示不推动内容 / %s：提示收起，不移焦点', async (_, leave) => {
    likePost.mockResolvedValue(refused(500))
    await open()
    await click(like())
    expect(screen.getByText('没有保存成功')).toBeVisible()
    const outside = document.body.appendChild(document.createElement('button'))
    const held = document.activeElement

    await leave(outside)

    expect(screen.getByText('没有保存成功')).not.toBeVisible()
    expect(document.activeElement).toBe(document.activeElement === outside ? outside : held)
    outside.remove()
  })

  it('超过每分钟次数 / 关掉提示：两个按钮仍不可用并说明原因，点一下再看到', async () => {
    likePost.mockResolvedValue(refused(429, { retryAfterSeconds: 30 }))
    await open()
    await click(like())
    await click(screen.getByRole('button', { name: '关闭' }))

    expect(screen.getByText(/操作太频繁/)).not.toBeVisible()
    for (const each of [like(), favorite()]) {
      expect(each).toHaveAttribute('aria-disabled', 'true')
      expect(each).toHaveAccessibleDescription('操作太频繁，请在 30 秒后再试')
    }

    await click(favorite())
    expect(screen.getByText(/操作太频繁/)).toBeVisible()
    expect(favoritePost).not.toHaveBeenCalled()
  })

  it('保存失败 / 关掉提示后又失败一次：照常提示', async () => {
    likePost.mockResolvedValue(refused(500))
    await open()
    await click(like())
    await click(screen.getByRole('button', { name: '关闭' }))
    await click(like())

    expect(screen.getByText('没有保存成功')).toBeVisible()
  })

  it('收藏一篇 / 打开时已收藏：不自动弹出「查看我的收藏」', async () => {
    vi.mocked(getMyReactions).mockResolvedValue(own(false, true))
    await open()

    expect(favorite()).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByText('查看我的收藏')).toBeNull()
    expect(tip()).toBeEmptyDOMElement()
  })

  it('英文界面 / 组名、按钮名和提示都是英文', async () => {
    account.entry = 'signed-out'
    renewal(401)
    vi.mocked(getMyReactions).mockResolvedValue(refused(401))
    await open('en', 46)
    const group = screen.getByRole('group', { name: 'Actions' })
    expectNames(actions(), ['Like 46', 'Favorite', 'Share'])

    await click(screen.getByRole('button', { name: 'Like 46' }))

    expect(screen.getByText('Sign in to like and favorite posts')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Sign in' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Close' })).toBeVisible()
    expect(group.outerHTML).not.toMatch(/[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/)
  })
})
