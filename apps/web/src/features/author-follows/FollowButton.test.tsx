import { act, fireEvent, render, screen } from '@testing-library/react'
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
const restore = () =>
  act(async () => {
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))
  })

function expectButton(name: string, pressed: boolean, disabled = false): void {
  expect(button(name)).toHaveAttribute('aria-pressed', String(pressed))
  expect(button(name)).toHaveAttribute('aria-disabled', String(disabled))
}

const sent = (following: boolean) =>
  expect.objectContaining({ body: { handle: 'linyi', following } })

beforeEach(() => {
  account.entry = 'signed-in'
  vi.mocked(getFollowState).mockReset().mockResolvedValue(state(false))
  vi.mocked(setFollow).mockReset().mockResolvedValue(state(true))
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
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
})
