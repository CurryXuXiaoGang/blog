import { render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Dock from './Dock'

const inset = vi.hoisted(() => ({ current: 0 }))
vi.mock('./useKeyboardInset', () => ({ useKeyboardInset: () => inset.current }))

const room = () => document.documentElement.style.scrollPaddingBottom

// jsdom has none. The first measurement does not wait for it.
beforeEach(() =>
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  ),
)

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('写作页面的手机与无障碍', () => {
  it('写作页面的手机与无障碍 / 光标行让开底部操作条与键盘，再多留一格间距', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(100)
    inset.current = 300

    const { unmount } = render(<Dock>操作条</Dock>)

    expect(room()).toBe('calc(400px + var(--space-2))')
    expect(document.body.style.paddingBottom).toBe('100px')
    unmount()
    expect(room()).toBe('')
  })

  it('写作页面的手机与无障碍 / 光标行离窗口上沿也留一格间距', () => {
    const above = () => document.documentElement.style.scrollPaddingTop
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(100)

    const { unmount } = render(<Dock>操作条</Dock>)

    expect(above()).toBe('var(--space-2)')
    unmount()
    expect(above()).toBe('')
  })

  it('写作页面的手机与无障碍 / 操作条不显示时不留位置', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(0)

    render(<Dock>操作条</Dock>)

    expect(room()).toBe('')
    expect(document.documentElement.style.scrollPaddingTop).toBe('')
  })
})
