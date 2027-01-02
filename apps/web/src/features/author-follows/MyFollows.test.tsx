import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { listFollows, setFollow } from '@/lib/api-client'
import { LanguageProvider } from '@/lib/i18n/LanguageProvider'
import type { Lang } from '@/lib/i18n/lang'
import { MyFollows } from './index'

vi.mock('@/lib/api-client', () => ({ listFollows: vi.fn(), setFollow: vi.fn() }))
vi.mock('@/lib/account/AccountEntryProvider', () => ({
  useAccountEntry: () => ({ entry: 'signed-in', authUrl: 'https://auth.example.test' }),
}))

const read = vi.mocked(listFollows)
const write = vi.mocked(setFollow)
const ok = (data: object) => ({ data, response: new Response(null, { status: 200 }) }) as never
const refused = (status: number, body: object = {}) =>
  ({ error: { status, ...body }, response: new Response(null, { status }) }) as never

const author = (handle: string, name: string, published = true) => ({
  handle,
  name,
  published,
  // 23:00 UTC is the next day in Shanghai.
  followedAt: '2026-12-30T23:00:00Z',
})
const LIN = author('linyi', '林一')
const OWNER = author('curry', 'curry')

const page = (items: object[], total = items.length, number = 1) =>
  ok({ items, page: number, pageSize: 50, total })
// What the API answers to a cancellation, `self` and all: nothing of it may be used.
const cancelled = () => ok({ following: false, self: true })

/** An answer given when the test says so. */
function later() {
  let give!: (answer: never) => void
  const answer = new Promise<never>((resolve) => (give = resolve))
  return { answer: answer as never, give: (value: never) => act(async () => give(value)) }
}

const onRead = vi.fn()
const onSignedOut = vi.fn()

async function open(lang: Lang = 'zh', on = false) {
  const view = render(
    <LanguageProvider initialLang={lang}>
      <MyFollows on={on} onRead={onRead} onGone={vi.fn()} onSignedOut={onSignedOut} />
    </LanguageProvider>,
  )
  await act(async () => {})
  return view
}

const button = (name: string, of: string) =>
  screen
    .getAllByRole('button', { name })
    .find((each) => each.closest('li')!.textContent!.includes(of))!
const click = (element: HTMLElement) => act(async () => void fireEvent.click(element))
const names = () =>
  screen.queryAllByRole('listitem').map((item) => item.querySelector('p')!.textContent)
const heading = () => screen.getByRole('heading', { level: 2 })

beforeEach(() => {
  read.mockReset().mockResolvedValue(page([LIN, OWNER]))
  write.mockReset().mockResolvedValue(cancelled())
  onRead.mockReset()
  onSignedOut.mockReset()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('管理关注的人', () => {
  it('取消一位 / 消失并读出「已取消关注」，焦点回标题，另一位仍在', async () => {
    await open()

    expect(heading()).toHaveTextContent('我关注的人')
    expect(names()).toEqual(['林一', 'curry'])
    expect(screen.getAllByText('关注于 2026-12-31')).toHaveLength(2)
    expect(screen.getByRole('link', { name: '林一' })).toHaveAttribute('href', '/authors/linyi/')
    expect(button('取消关注', '林一')).toHaveAccessibleDescription(/林一/)
    expect(onRead).toHaveBeenCalledExactlyOnceWith(true)

    await click(button('取消关注', '林一'))

    expect(write.mock.calls[0]![0]!.body).toEqual({ handle: 'linyi', following: false })
    expect(names()).toEqual(['curry'])
    expect(screen.getByText('已取消关注').closest('[role="status"]')).not.toBeNull()
    expect(heading()).toHaveFocus()

    await click(button('取消关注', 'curry'))
    expect(screen.getByText('还没有关注的人')).toBeInTheDocument()
    expect(screen.getByText('已取消关注')).toBeInTheDocument()
  })

  it('没有关注 / 写「还没有关注的人」', async () => {
    read.mockResolvedValue(page([]))
    await open()

    expect(heading()).toHaveTextContent('我关注的人')
    expect(screen.getByText('还没有关注的人')).toBeInTheDocument()
    expect(screen.queryByRole('list')).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('作者的文章都下线了 / 笔名仍在，没有链接，可以取消', async () => {
    read.mockResolvedValue(page([author('linyi', '林一', false)]))
    await open()

    expect(names()).toEqual(['林一'])
    expect(screen.queryByRole('link')).toBeNull()
    await click(button('取消关注', '林一'))
    expect(screen.getByText('已取消关注')).toBeInTheDocument()
  })

  it('英文界面 / 除笔名外没有中文', async () => {
    const view = await open('en')

    expect(heading()).toHaveTextContent('People I follow')
    expect(screen.getAllByText('Followed on 2026-12-31')).toHaveLength(2)
    await click(button('Unfollow', '林一'))
    expect(screen.getByText('Unfollowed')).toBeInTheDocument()
    await click(button('Unfollow', 'curry'))
    expect(screen.getByText('You don’t follow anyone yet')).toBeInTheDocument()
    expect(view.container.textContent).not.toMatch(/[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/)
  })

  it('超过 50 位 / 逐页读齐，重复的只写一次', async () => {
    const many = Array.from({ length: 51 }, (_, i) => author(`a${i}`, `作者${i}`))
    read
      .mockResolvedValueOnce(page(many.slice(0, 50), 51))
      // Someone followed in between: the last of page one comes again.
      .mockResolvedValueOnce(page(many.slice(49), 52, 2))
    await open()

    expect(read.mock.calls.map(([options]) => options!.query)).toEqual([
      { page: 1, page_size: 50 },
      { page: 2, page_size: 50 },
    ])
    expect(names()).toHaveLength(51)
  })

  it('保存失败 / 「没有保存成功」与「重试」，仍在列表里', async () => {
    write.mockResolvedValueOnce(refused(500))
    await open()
    await click(button('取消关注', '林一'))

    expect(screen.getByText('没有保存成功')).toBeInTheDocument()
    expect(names()).toEqual(['林一', 'curry'])
    await click(screen.getByRole('button', { name: '重试' }))
    expect(names()).toEqual(['curry'])
    expect(screen.queryByText('没有保存成功')).toBeNull()
  })

  it('保存失败 / 断网后再点「取消关注」：再发一次', async () => {
    write.mockResolvedValueOnce({ error: new TypeError('x') } as never)
    await open()
    await click(button('取消关注', '林一'))
    expect(names()).toEqual(['林一', 'curry'])

    await click(button('取消关注', '林一'))

    expect(write).toHaveBeenCalledTimes(2)
    expect(write).toHaveBeenLastCalledWith(
      expect.objectContaining({ body: { handle: 'linyi', following: false } }),
    )
    expect(names()).toEqual(['curry'])
  })

  it('读取失败 / 没读成功过：只写「暂时读不出来」与「重试」，焦点留在这一段', async () => {
    read.mockResolvedValueOnce(refused(500))
    const view = await open()

    expect(view.container.textContent).toBe('暂时读不出来重试')
    expect(onRead).not.toHaveBeenCalled()
    await click(screen.getByRole('button', { name: '重试' }))
    expect(names()).toEqual(['林一', 'curry'])
    expect(view.container.querySelector('section')).toHaveFocus()
    expect(onRead).toHaveBeenCalledExactlyOnceWith(true)
  })

  it('读取失败 / 读成功过以后再读失败：标题照旧', async () => {
    read.mockResolvedValueOnce(refused(500))
    await open('zh', true)

    expect(heading()).toHaveTextContent('我关注的人')
    expect(screen.getByText('暂时读不出来')).toBeInTheDocument()
    expect(screen.queryByText('还没有关注的人')).toBeNull()
    await click(screen.getByRole('button', { name: '重试' }))
    expect(heading()).toHaveFocus()
  })

  it('关注的频率限制 / 说明多久后可再试，到时间以前按钮不可用', async () => {
    vi.useFakeTimers()
    write.mockResolvedValueOnce(refused(429, { code: 'follows_busy', retryAfterSeconds: 30 }))
    await open()
    await click(button('取消关注', '林一'))

    expect(screen.getByText('操作太频繁，请在 30 秒后再试')).toBeInTheDocument()
    expect(button('取消关注', 'curry')).toHaveAttribute('aria-disabled', 'true')
    await click(button('取消关注', 'curry'))
    expect(write).toHaveBeenCalledOnce()

    await act(() => vi.advanceTimersByTimeAsync(30_000))
    expect(button('取消关注', 'curry')).toHaveAttribute('aria-disabled', 'false')
  })

  it('读取超过 1 秒 / 只写「正在读取」，还不提关注', async () => {
    vi.useFakeTimers()
    read.mockReturnValue(later().answer)
    const view = await open()
    expect(view.container.textContent).toBe('')

    await act(() => vi.advanceTimersByTimeAsync(1000))
    expect(view.container.textContent).toBe('正在读取')
  })

  it('取消 / 登录已失效时交给页面说明', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 401 })),
    )
    write.mockResolvedValue(refused(401))
    await open()
    await click(button('取消关注', '林一'))

    expect(onSignedOut).toHaveBeenCalledOnce()
  })
})

describe('关注默认关闭', () => {
  it('接口 404 / 整段不出现', async () => {
    read.mockResolvedValue(refused(404))
    const view = await open()

    expect(view.container.textContent).toBe('')
    expect(onRead).toHaveBeenCalledExactlyOnceWith(false)
  })
})

describe('管理关注的人 / 样子', () => {
  const css = () => readFileSync(join(__dirname, 'myFollows.module.css'), 'utf8')

  it('笔名照列表标题：悬停与按下不变色，只有下划线', () => {
    expect(css()).not.toMatch(/a:(hover|active)/)
  })

  it('笔名有没有链接高度相同', async () => {
    const shared = readFileSync(join(__dirname, '../post-reactions/reactions.module.css'), 'utf8')
    await open()

    // The link takes the shared action's height; the name around it, linked or not, the same.
    expect(screen.getByRole('link', { name: '林一' }).className).toMatch(/action/)
    const height = (sheet: string, selector: string) =>
      /min-height: ([^;]+);/.exec(sheet.slice(sheet.indexOf(selector)))?.[1]
    expect(height(css(), '.name {')).toBe(height(shared, '.button,\n.action {'))
  })
})

describe('打开这两页不透露关注了谁', () => {
  it('/me 的名单 / 链接是普通链接，不预取，没有图片', async () => {
    const view = await open()

    expect(view.container.querySelector('img')).toBeNull()
    expect(readFileSync(join(__dirname, 'MyFollows.tsx'), 'utf8')).not.toContain('next/link')
    expect(document.querySelector('link[rel="prefetch"]')).toBeNull()
  })
})

describe('关注只有本人知道 / 换人以后', () => {
  it('离开后才到的回应 / 不再读下一页', async () => {
    const first = later()
    read.mockReturnValue(first.answer)
    const view = await open()
    view.unmount()
    await first.give(page([LIN], 2))

    expect(read).toHaveBeenCalledOnce()
    expect(onRead).not.toHaveBeenCalled()
  })

  it.each([
    ['离开页面', (view: { unmount(): void }) => view.unmount()],
    [
      '进后退缓存',
      () =>
        window.dispatchEvent(Object.assign(new Event('pagehide'), { persisted: true }) as Event),
    ],
  ])('%s以后续上登录 / 不把上一位读者的取消再发出去', async (_, leave) => {
    let renew!: (answer: Response) => void
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>((resolve) => (renew = resolve))),
    )
    write.mockResolvedValueOnce(refused(401))
    const view = await open()
    await click(button('取消关注', '林一'))
    await act(async () => void leave(view))
    await act(async () => renew(new Response(null, { status: 200 })))

    expect(write).toHaveBeenCalledOnce()
  })
})
