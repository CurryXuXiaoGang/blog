import { act, fireEvent, render, screen } from '@testing-library/react'
import { flushSync } from 'react-dom'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getFollowState, setFollow } from '@/lib/api-client'
import { LanguageProvider } from '@/lib/i18n/LanguageProvider'
import type { Lang } from '@/lib/i18n/lang'
import { loginUrl } from '@/lib/login'
import FollowButton from './FollowButton'

vi.mock('@/lib/api-client', () => ({ getFollowState: vi.fn(), setFollow: vi.fn() }))

const account = vi.hoisted(() => ({ entry: 'signed-in', authUrl: 'https://auth.example.test' }))
vi.mock('@/lib/account/AccountEntryProvider', () => ({ useAccountEntry: () => account }))

/** The logic's chunk, which can fail to arrive. */
const chunk = vi.hoisted(() => ({ lost: false }))
vi.mock('./FollowControl', async (importOriginal) => {
  const { default: Control } = await importOriginal<typeof import('./FollowControl')>()
  return {
    get default() {
      if (chunk.lost) throw new TypeError('Failed to fetch dynamically imported module')
      return Control
    },
  }
})

const ok = (data: object) => ({ data, response: new Response(null, { status: 200 }) }) as never
const refused = (status: number, body: object = {}) =>
  ({ error: { status, ...body }, response: new Response(null, { status }) }) as never
const offline = { error: new TypeError('x') } as never
const state = (following: boolean, self = false) => ok({ following, self })

/** An answer given when the test says so. */
function later() {
  let give!: (answer: never) => void
  const answer = new Promise<never>((resolve) => (give = resolve))
  return { answer: answer as never, give: (value: never) => act(async () => give(value)) }
}

const tree = (lang: Lang = 'zh', copies = 1) => (
  <LanguageProvider initialLang={lang}>
    {Array.from({ length: copies }, (_, i) => (
      <FollowButton key={i} handle="linyi" />
    ))}
  </LanguageProvider>
)

async function open(lang: Lang = 'zh', copies = 1) {
  const page = render(tree(lang, copies))
  // The logic is a chunk of its own.
  await act(() => vi.dynamicImportSettled())
  return page
}

const button = (name = '关注') => screen.getByRole('button', { name })
const click = (target: HTMLElement) => act(async () => void fireEvent.click(target))
const escape = () => act(async () => void fireEvent.keyDown(document.body, { key: 'Escape' }))
const restore = () =>
  act(async () => {
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))
  })

/**
 * For a real key press: the browser runs microtasks between two listeners, where React renders
 * and may take the later listener away. A scripted event does not, and `act` holds rendering back,
 * so this renders after every keydown listener on the document. Returns the key press.
 */
function renderBetweenListeners(): () => void {
  const add = document.addEventListener.bind(document)
  const remove = document.removeEventListener.bind(document)
  const wrapped = new Map<unknown, EventListener>()
  vi.spyOn(document, 'addEventListener').mockImplementation((type, listener, options) => {
    if (type !== 'keydown') return add(type, listener, options)
    const then: EventListener = (event) => {
      ;(listener as EventListener)(event)
      flushSync(() => {})
    }
    wrapped.set(listener, then)
    add(type, then, options)
  })
  vi.spyOn(document, 'removeEventListener').mockImplementation((type, listener, options) =>
    remove(type, wrapped.get(listener) ?? listener, options),
  )
  return () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', false)
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    vi.unstubAllGlobals()
  }
}

function expectButton(name: string, pressed: boolean, disabled = false): void {
  expect(button(name)).toHaveAttribute('aria-pressed', String(pressed))
  expect(button(name)).toHaveAttribute('aria-disabled', String(disabled))
}

const sent = (following: boolean) =>
  expect.objectContaining({ body: { handle: 'linyi', following } })

beforeEach(() => {
  chunk.lost = false
  account.entry = 'signed-in'
  vi.mocked(getFollowState).mockReset().mockResolvedValue(state(false))
  vi.mocked(setFollow).mockReset().mockResolvedValue(state(true))
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('关注和取消关注', () => {
  it('关注和取消关注 / 首屏外壳：「关注」，还不可点，不发请求', () => {
    account.entry = 'pending'
    const html = renderToString(tree())

    expect(html).toContain('关注</button>')
    expect(html).toContain('aria-disabled="true"')
    expect(html).toContain('aria-pressed="false"')
    expect(getFollowState).not.toHaveBeenCalled()
  })

  it('关注和取消关注 / 身份还没确认：点了什么都不做', async () => {
    account.entry = 'pending'
    await open()
    await click(button())

    expectButton('关注', false, true)
    expect(getFollowState).not.toHaveBeenCalled()
    expect(setFollow).not.toHaveBeenCalled()
  })

  it('没登录 / 「登录后才能关注」与同页眉一样的登录链接，不发关注请求', async () => {
    account.entry = 'signed-out'
    await open()
    expectButton('关注', false)
    expect(screen.getByRole('status')).toBeEmptyDOMElement()

    await click(button())

    expect(screen.getByRole('status')).toHaveTextContent('登录后才能关注')
    expect(screen.getByRole('link', { name: '登录' })).toHaveAttribute(
      'href',
      loginUrl(account.authUrl, window.location.href),
    )
    expectButton('关注', false)
    expect(getFollowState).not.toHaveBeenCalled()
    expect(setFollow).not.toHaveBeenCalled()
  })

  it('没登录 / 之后确认已登录：提示消失，不自动关注', async () => {
    account.entry = 'signed-out'
    const page = await open()
    await click(button())

    account.entry = 'signed-in'
    await act(async () => page.rerender(tree()))

    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    expectButton('关注', false)
    expect(setFollow).not.toHaveBeenCalled()
  })

  it('关注再取消 / 读到状态前不可点，关注、取消都不用确认', async () => {
    const read = later()
    vi.mocked(getFollowState).mockReturnValue(read.answer)
    await open()
    expectButton('关注', false, true)
    await click(button())
    expect(setFollow).not.toHaveBeenCalled()

    await read.give(state(false))
    expectButton('关注', false)
    expect(getFollowState).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ body: { handle: 'linyi' } }),
    )

    await click(button())
    expectButton('已关注', true)
    expect(setFollow).toHaveBeenLastCalledWith(sent(true))

    // The answer to a cancellation says self=false even to oneself: never taken from it.
    vi.mocked(setFollow).mockResolvedValue(state(false))
    await click(button('已关注'))
    expectButton('关注', false)
    expect(setFollow).toHaveBeenLastCalledWith(sent(false))
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })

  it('关注再取消 / 已经关注过：打开就是「已关注」', async () => {
    vi.mocked(getFollowState).mockResolvedValue(state(true))
    await open()

    expectButton('已关注', true)
  })

  it('关注再取消 / 请求返回之前连点两次：以最后一次为准，一次只发一个', async () => {
    const put = later()
    vi.mocked(setFollow).mockReturnValueOnce(put.answer).mockResolvedValue(state(false))
    await open()
    await click(button())
    expectButton('已关注', true)
    await click(button('已关注'))
    expectButton('关注', false)
    expect(setFollow).toHaveBeenCalledTimes(1)

    await put.give(state(true))
    expect(setFollow).toHaveBeenCalledTimes(2)
    expectButton('关注', false)
  })

  it('自己 / 位置写「这是你」，没有按钮', async () => {
    vi.mocked(getFollowState).mockResolvedValue(state(false, true))
    await open()

    expect(screen.getByText('这是你')).toBeInTheDocument()
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.queryByText('关注')).toBeNull()
  })

  it.each([
    ['500', refused(500)],
    ['429 too_fast', refused(429, { code: 'too_fast', retryAfterSeconds: 60 })],
    ['断网', offline],
  ])('保存失败与不存在 / 状态读不到（%s）：不提示，点了先重读再关注', async (_, answer) => {
    vi.mocked(getFollowState).mockResolvedValueOnce(answer)
    await open()
    expectButton('关注', false)
    expect(screen.getByRole('status')).toBeEmptyDOMElement()

    await click(button())
    expect(getFollowState).toHaveBeenCalledTimes(2)
    expect(setFollow).toHaveBeenCalledExactlyOnceWith(sent(true))
    expectButton('已关注', true)
  })

  it('保存失败与不存在 / 重读仍失败：才说「没有保存成功」', async () => {
    vi.mocked(getFollowState).mockResolvedValue(refused(500))
    await open()
    await click(button())

    expect(screen.getByRole('status')).toHaveTextContent('没有保存成功')
    expectButton('关注', false)
    expect(setFollow).not.toHaveBeenCalled()
  })

  it('保存失败与不存在 / 500：回到点击前，「重试」成功', async () => {
    vi.mocked(setFollow).mockResolvedValueOnce(refused(500))
    await open()
    await click(button())

    expectButton('关注', false)
    expect(screen.getByRole('status')).toHaveTextContent('没有保存成功')

    await click(screen.getByRole('button', { name: '重试' }))
    expectButton('已关注', true)
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    expect(button('已关注')).toHaveFocus()
  })

  it.each([
    ['断网', offline],
    ['500', refused(500)],
  ])(
    '保存失败与不存在 / 关注存下了但回应没到（%s），其间又点取消：取消仍然发出',
    async (_, answer) => {
      // What the API has stored: the follow is carried out, and only its answer is lost.
      let stored = false
      const pending = later()
      vi.mocked(setFollow).mockImplementation((async (options: {
        body: { following: boolean }
      }) => {
        stored = options.body.following
        return stored ? pending.answer : state(false)
      }) as never)
      await open()
      await click(button())
      await click(button('已关注'))
      expect(setFollow).toHaveBeenCalledTimes(1)
      expect(stored).toBe(true)

      await pending.give(answer)

      expect(setFollow).toHaveBeenCalledTimes(2)
      expect(setFollow).toHaveBeenLastCalledWith(sent(false))
      expect(stored).toBe(false)
      expectButton('关注', false)
      expect(screen.getByRole('status')).toBeEmptyDOMElement()
    },
  )

  it('超过每分钟次数 / 429：「操作太频繁」与时间，到时间才恢复', async () => {
    vi.mocked(setFollow).mockResolvedValueOnce(
      refused(429, { code: 'follows_busy', retryAfterSeconds: 30 }),
    )
    await open()
    vi.useFakeTimers()
    await click(button())

    expect(screen.getByRole('status')).toHaveTextContent('操作太频繁，请在 30 秒后再试')
    expectButton('关注', false, true)
    expect(button()).toHaveAccessibleDescription('操作太频繁，请在 30 秒后再试')
    await click(button())
    expect(setFollow).toHaveBeenCalledTimes(1)

    await act(() => vi.advanceTimersByTimeAsync(30_000))
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    expectButton('关注', false)
  })

  it('保存失败与不存在 / 登录过期且续期不了：「登录后才能关注」', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 401 })),
    )
    vi.mocked(setFollow).mockResolvedValue(refused(401))
    await open()
    await click(button())

    expect(screen.getByRole('status')).toHaveTextContent('登录后才能关注')
    expectButton('关注', false)
  })

  it('英文界面 / 没登录：「Sign in to follow authors」与「Sign in」，没有中文', async () => {
    account.entry = 'signed-out'
    const { container } = await open('en')
    await click(button('Follow'))

    expect(screen.getByRole('status')).toHaveTextContent('Sign in to follow authors')
    expect(screen.getByRole('link', { name: 'Sign in' })).toBeInTheDocument()
    expect(container.textContent).not.toMatch(/[一-鿿]/)
  })

  it('英文界面 / 「Following」再到「Follow」；失败与限流的文字', async () => {
    await open('en')
    await click(button('Follow'))
    expectButton('Following', true)

    vi.mocked(setFollow).mockResolvedValueOnce(refused(500))
    await click(button('Following'))
    expect(screen.getByRole('status')).toHaveTextContent('That was not saved')
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()

    await click(screen.getByRole('button', { name: 'Try again' }))
    expectButton('Follow', false)

    vi.mocked(setFollow).mockResolvedValueOnce(refused(429, { retryAfterSeconds: 30 }))
    await click(button('Follow'))
    expect(screen.getByRole('status')).toHaveTextContent(
      'Too many actions. Please try again in 30 s',
    )
  })

  it('英文界面 / 自己：「This is you」', async () => {
    vi.mocked(getFollowState).mockResolvedValue(state(false, true))
    await open('en')

    expect(screen.getByText('This is you')).toBeInTheDocument()
  })

  it('关注再取消 / 两个按钮共用状态：点一个两个都变，请求只发一次', async () => {
    await open('zh', 2)
    expect(getFollowState).toHaveBeenCalledTimes(1)
    const [first] = screen.getAllByRole('button', { name: '关注' })

    await click(first!)

    const both = screen.getAllByRole('button', { name: '已关注' })
    expect(both).toHaveLength(2)
    for (const each of both) expect(each).toHaveAttribute('aria-pressed', 'true')
    expect(setFollow).toHaveBeenCalledTimes(1)
  })

  it('关注再取消 / 从后退缓存恢复：丢掉旧状态重读，两个按钮只读一次', async () => {
    vi.mocked(getFollowState).mockResolvedValue(state(true))
    await open('zh', 2)
    const read = later()
    vi.mocked(getFollowState).mockReturnValue(read.answer)

    await restore()
    // Nothing of the reader before is shown while it is read.
    for (const each of screen.getAllByRole('button', { name: '关注' })) {
      expect(each).toHaveAttribute('aria-disabled', 'true')
    }
    expect(getFollowState).toHaveBeenCalledTimes(2)

    await read.give(state(false))
    for (const each of screen.getAllByRole('button', { name: '关注' })) {
      expect(each).toHaveAttribute('aria-disabled', 'false')
    }
  })

  it('关注再取消 / 离开页面后再打开：重新读取', async () => {
    const page = await open()
    page.unmount()
    vi.mocked(getFollowState).mockResolvedValue(state(true))
    await open()

    expectButton('已关注', true)
  })

  it('没登录 / 按 Escape 收起提示，焦点回到按钮；再点一次重新出现', async () => {
    account.entry = 'signed-out'
    await open()
    await click(button())
    screen.getByRole('link', { name: '登录' }).focus()

    await escape()
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    expect(button()).toHaveFocus()

    await click(button())
    expect(screen.getByRole('status')).toHaveTextContent('登录后才能关注')
  })

  it('保存失败与不存在 / 按 Escape 收起提示，焦点回到按钮；再点一次重新出现', async () => {
    vi.mocked(setFollow).mockResolvedValue(refused(500))
    await open()
    await click(button())
    screen.getByRole('button', { name: '重试' }).focus()

    await escape()
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    expect(button()).toHaveFocus()

    await click(button())
    expect(screen.getByRole('status')).toHaveTextContent('没有保存成功')
  })

  it('超过每分钟次数 / 按 Escape 只收起提示，到时间前按钮仍不可用', async () => {
    vi.mocked(setFollow).mockResolvedValueOnce(refused(429, { retryAfterSeconds: 30 }))
    await open()
    vi.useFakeTimers()
    await click(button())
    const notice = screen.getByRole('status')
    expect(notice).not.toHaveAttribute('data-closed')

    await escape()
    // Kept in the page, so that it still describes the button and still counts the time.
    expect(notice).toHaveAttribute('data-closed')
    expectButton('关注', false, true)
    expect(button()).toHaveFocus()
    expect(button()).toHaveAccessibleDescription('操作太频繁，请在 30 秒后再试')

    await click(button())
    expect(notice).not.toHaveAttribute('data-closed')
    expect(setFollow).toHaveBeenCalledTimes(1)

    await escape()
    await act(() => vi.advanceTimersByTimeAsync(30_000))
    expect(notice).toBeEmptyDOMElement()
    expect(notice).not.toHaveAttribute('data-closed')
    expectButton('关注', false)
  })

  it.each([
    ['zh', '暂时读不出来', '重试'],
    ['en', 'This can’t be loaded right now', 'Try again'],
  ] as const)(
    '保存失败与不存在 / 按钮的脚本没有下载到（%s）：就地提示，重试后显示按钮',
    async (lang, said, retry) => {
      chunk.lost = true
      await open(lang)
      expect(screen.getByRole('status')).toHaveTextContent(said)
      expect(screen.queryByRole('button', { name: /关注|Follow/ })).toBeNull()

      chunk.lost = false
      const again = screen.getByRole('button', { name: retry })
      again.focus()
      await click(again)
      await act(() => vi.dynamicImportSettled())

      expect(screen.queryByText(said)).toBeNull()
      expect(button(lang === 'zh' ? '关注' : 'Follow')).toHaveFocus()
    },
  )

  it('关注再取消 / 逻辑下载好换上时，键盘焦点留在按钮上', async () => {
    render(tree())
    const placeholder = button()
    placeholder.focus()
    await act(() => vi.dynamicImportSettled())

    expect(button()).not.toBe(placeholder)
    expect(button()).toHaveFocus()
  })

  it('关注再取消 / 换上按钮时不抢别处的焦点', async () => {
    await open()

    expect(document.body).toHaveFocus()
  })

  it.each([
    ['从后退缓存恢复', () => restore()],
    [
      '进后退缓存',
      () =>
        act(async () => {
          window.dispatchEvent(Object.assign(new Event('pagehide'), { persisted: true }))
        }),
    ],
  ])('关注只有本人知道 / %s以后，排着的写操作不再发出', async (_, leave) => {
    const put = later()
    vi.mocked(setFollow).mockReturnValueOnce(put.answer)
    await open()
    await click(button())
    await click(button('已关注'))

    await leave()
    await put.give(state(true))

    expect(setFollow).toHaveBeenCalledTimes(1)
  })

  it('关注再取消 / 站内换页以后，排着的取消仍然发出：以最后一次为准', async () => {
    const put = later()
    vi.mocked(setFollow).mockReturnValueOnce(put.answer).mockResolvedValue(state(false))
    const page = await open()
    await click(button())
    await click(button('已关注'))

    page.unmount()
    await put.give(state(true))

    expect(setFollow).toHaveBeenCalledTimes(2)
    expect(setFollow).toHaveBeenLastCalledWith(sent(false))
  })

  it('关注再取消 / 站内换页时还在读状态的点击，读到后仍然发出', async () => {
    vi.mocked(getFollowState).mockResolvedValueOnce(refused(500))
    const page = await open()
    const read = later()
    vi.mocked(getFollowState).mockReturnValue(read.answer)
    await click(button())

    page.unmount()
    await read.give(state(false))

    expect(setFollow).toHaveBeenCalledExactlyOnceWith(sent(true))
  })

  it('关注再取消 / 还没发完就回到页面：接着用原来的状态，不另发一路', async () => {
    const put = later()
    vi.mocked(setFollow).mockReturnValueOnce(put.answer).mockResolvedValue(state(false))
    const page = await open()
    await click(button())
    page.unmount()

    await open()
    expectButton('已关注', true)
    await click(button('已关注'))
    expect(setFollow).toHaveBeenCalledTimes(1)
    await put.give(state(true))

    expect(setFollow).toHaveBeenCalledTimes(2)
    expect(getFollowState).toHaveBeenCalledTimes(1)
    expectButton('关注', false)
  })

  it('关注只有本人知道 / 站内换页以后进后退缓存：排着的写操作不再发出', async () => {
    const put = later()
    vi.mocked(setFollow).mockReturnValueOnce(put.answer)
    const page = await open()
    await click(button())
    await click(button('已关注'))
    page.unmount()

    await act(async () => {
      window.dispatchEvent(Object.assign(new Event('pagehide'), { persisted: true }))
    })
    await put.give(state(true))

    expect(setFollow).toHaveBeenCalledTimes(1)
  })

  it('关注只有本人知道 / 续期期间换了页面：不用新的登录重发旧的关注', async () => {
    let renewed!: (response: Response) => void
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>((resolve) => (renewed = resolve))),
    )
    vi.mocked(setFollow).mockResolvedValueOnce(refused(401))
    await open()
    await click(button())

    await restore()
    await act(async () => renewed(new Response(null, { status: 200 })))

    expect(setFollow).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['没登录', 'signed-out', refused(500)],
    ['保存失败', 'signed-in', refused(500)],
    ['限流', 'signed-in', refused(429, { retryAfterSeconds: 30 })],
  ])('没登录 / Escape：焦点在别处时只收起提示，不把焦点拉回来（%s）', async (_, entry, answer) => {
    account.entry = entry
    vi.mocked(setFollow).mockResolvedValue(answer)
    render(
      <>
        {tree()}
        <a href="/elsewhere">elsewhere</a>
      </>,
    )
    await act(() => vi.dynamicImportSettled())
    await click(button())
    const elsewhere = screen.getByRole('link', { name: 'elsewhere' })
    elsewhere.focus()

    await escape()

    expect(elsewhere).toHaveFocus()
    const notice = screen.getByRole('status')
    expect(notice.hasAttribute('data-closed') || notice.childElementCount === 0).toBe(true)
  })

  it('保存失败与不存在 / Escape：焦点没在任何地方时回到按钮', async () => {
    vi.mocked(setFollow).mockResolvedValue(refused(500))
    await open()
    await click(button())
    ;(document.activeElement as HTMLElement).blur()

    await escape()

    expect(button()).toHaveFocus()
  })

  it.each([0, 1])(
    '保存失败与不存在 / 两个按钮：Escape 回到焦点所在的那一个（第 %i 个）',
    async (i) => {
      vi.mocked(setFollow).mockResolvedValue(refused(500))
      await open('zh', 2)
      await click(screen.getAllByRole('button', { name: '关注' })[i]!)
      screen.getAllByRole('button', { name: '重试' })[i]!.focus()

      await escape()

      expect(screen.queryByRole('button', { name: '重试' })).toBeNull()
      expect(screen.getAllByRole('button', { name: '关注' })[i]).toHaveFocus()
    },
  )

  it.each([0, 1])(
    '保存失败与不存在 / 两个按钮，两次监听之间界面已更新：Escape 回到焦点所在的那一个（第 %i 个）',
    async (i) => {
      const press = renderBetweenListeners()
      vi.mocked(setFollow).mockResolvedValue(refused(500))
      await open('zh', 2)
      await click(screen.getAllByRole('button', { name: '关注' })[i]!)
      screen.getAllByRole('button', { name: '重试' })[i]!.focus()

      press()

      expect(screen.queryByRole('button', { name: '重试' })).toBeNull()
      expect(screen.getAllByRole('button', { name: '关注' })[i]).toHaveFocus()
    },
  )

  it('保存失败与不存在 / 两个按钮其中一个被样式藏起：Escape 时焦点没在任何地方，回到看得见的那个', async () => {
    const press = renderBetweenListeners()
    vi.mocked(setFollow).mockResolvedValue(refused(500))
    await open('zh', 2)
    const [hidden, visible] = screen.getAllByRole('button', { name: '关注' })
    await click(visible!)
    // As a browser treats an element under display: none; jsdom lays nothing out.
    hidden!.focus = () => {}
    ;(document.activeElement as HTMLElement).blur()

    press()

    expect(visible).toHaveFocus()
  })

  it('关注和取消关注 / 首屏外壳：英文由服务器画好', () => {
    const html = renderToString(tree('en'))

    expect(html).toContain('Follow</button>')
    expect(html).not.toContain('关注')
  })

  it.each([
    ['没登录', 'zh', 'signed-out', refused(500), '关闭'],
    ['保存失败', 'zh', 'signed-in', refused(500), '关闭'],
    ['保存失败（英文）', 'en', 'signed-in', refused(500), 'Close'],
  ] as const)(
    '没登录 / 提示能关掉：%s，点关闭键后提示消失、焦点回到按钮',
    async (_, lang, entry, answer, close) => {
      account.entry = entry
      vi.mocked(setFollow).mockResolvedValue(answer)
      await open(lang)
      const name = lang === 'zh' ? '关注' : 'Follow'
      await click(button(name))

      await click(screen.getByRole('button', { name: close }))

      expect(screen.getByRole('status')).toBeEmptyDOMElement()
      expect(button(name)).toHaveFocus()
      await click(button(name))
      expect(screen.getByRole('status')).not.toBeEmptyDOMElement()
    },
  )

  it('超过每分钟次数 / 关闭键只收起提示，按钮的说明里没有「关闭」', async () => {
    vi.mocked(setFollow).mockResolvedValueOnce(refused(429, { retryAfterSeconds: 30 }))
    await open()
    await click(button())
    expect(button()).toHaveAccessibleDescription('操作太频繁，请在 30 秒后再试')

    await click(screen.getByRole('button', { name: '关闭' }))

    expect(screen.getByRole('status')).toHaveAttribute('data-closed')
    expectButton('关注', false, true)
    expect(button()).toHaveFocus()
    // Out of sight, so it must not stay in the Tab order either.
    expect(screen.queryByRole('button', { name: '关闭' })).toBeNull()

    await click(button())
    expect(screen.getByRole('button', { name: '关闭' })).toBeInTheDocument()
  })
})
