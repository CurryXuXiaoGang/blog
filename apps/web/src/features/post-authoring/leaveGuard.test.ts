import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installLeaveGuard } from './leaveGuard'

const QUESTION = '有还没保存的内容，确定离开？'

let dirty = true
let question = QUESTION
let uninstall: () => void
const ask = vi.fn<(question?: string) => boolean>()

/** Clicks the link; true when the browser, or the page's own handler, may follow it. */
function click(html: string, init: MouseEventInit = {}): boolean {
  document.body.innerHTML = html
  const followed = vi.fn((event: Event) => {
    const free = !event.defaultPrevented
    event.preventDefault()
    return free
  })
  document.body.addEventListener('click', followed, { once: true })
  document.body
    .querySelector('a, button')!
    .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...init }))
  return followed.mock.results[0]!.value as boolean
}

/** True when the browser would ask before unloading. */
function unload(): boolean {
  const event = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(event)
  return event.defaultPrevented
}

beforeEach(() => {
  dirty = true
  question = QUESTION
  ask.mockReset().mockReturnValue(false)
  vi.stubGlobal('confirm', ask)
  uninstall = installLeaveGuard(
    () => dirty,
    () => question,
  )
})

afterEach(() => {
  uninstall()
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

describe('离开前确认', () => {
  it('点页眉链接 / 取消就不走', () => {
    expect(click('<a href="/"><span>首页</span></a>')).toBe(false)

    expect(ask.mock.calls).toEqual([[QUESTION]])
  })

  it('点页眉链接 / 确认就走，浏览器不再问第二次', () => {
    ask.mockReturnValue(true)

    expect(click('<a href="/write">写作</a>')).toBe(true)
    expect(unload()).toBe(false)
    // Only for that one time: the page may still be here.
    expect(unload()).toBe(true)
  })

  it('点通往别的网站的入口并取消 / 取消不跟随，确认后跟随且浏览器不再问', () => {
    const link = '<a href="https://curryxu.com/">curryxu</a>'
    expect(click(link)).toBe(false)

    ask.mockReturnValue(true)

    expect(click(link)).toBe(true)
    expect(unload()).toBe(false)
    expect(ask.mock.calls).toEqual([[QUESTION], [QUESTION]])
  })

  it('离开前确认 / 关闭或刷新时交给浏览器询问', () => {
    expect(unload()).toBe(true)
  })

  it('已全部保存 / 不询问', () => {
    dirty = false

    expect(click('<a href="/">首页</a>')).toBe(true)
    expect(unload()).toBe(false)
    expect(ask).not.toHaveBeenCalled()
  })

  it.each<[string, string, MouseEventInit]>([
    ['按钮', '<button type="button">保存</button>', {}],
    ['本页内跳转', '<a href="#main">跳到正文</a>', {}],
    ['新标签页', '<a href="/" target="_blank">首页</a>', {}],
    ['下载', '<a href="/x" download>下载</a>', {}],
    ['邮件地址', '<a href="mailto:a@example.com">写信</a>', {}],
    ['按着 Ctrl', '<a href="/">首页</a>', { ctrlKey: true }],
    ['按着 Command', '<a href="/">首页</a>', { metaKey: true }],
    ['按着 Shift', '<a href="/">首页</a>', { shiftKey: true }],
    ['按着 Alt', '<a href="/">首页</a>', { altKey: true }],
    ['中键', '<a href="/">首页</a>', { button: 1 }],
  ])('离开前确认 / %s不离开本页，不询问', (_, html, init) => {
    expect(click(html, init)).toBe(true)
    expect(ask).not.toHaveBeenCalled()
  })

  it('写作页面的英文界面 / 离开未保存的页面：句子在点击时取', () => {
    question = 'You have unsaved work. Leave this page?'

    click('<a href="/">Blog</a>')

    expect(ask.mock.calls).toEqual([['You have unsaved work. Leave this page?']])
  })

  it('离开前确认 / 撤掉后不再询问', () => {
    uninstall()

    expect(click('<a href="/">首页</a>')).toBe(true)
    expect(unload()).toBe(false)
  })
})
