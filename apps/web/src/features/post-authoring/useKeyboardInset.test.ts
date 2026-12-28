import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useKeyboardInset } from './useKeyboardInset'

/** A visual viewport of this height in a window 800px high. */
function viewport(height: number, offsetTop = 0) {
  const target = Object.assign(new EventTarget(), { height, offsetTop })
  vi.stubGlobal('innerHeight', 800)
  vi.stubGlobal('visualViewport', target)
  return target
}

afterEach(() => vi.unstubAllGlobals())

describe('手机上的操作条', () => {
  it.each([
    ['没有键盘', 800, 0, 0],
    ['键盘盖住下面 300px', 500, 0, 300],
    ['键盘弹出且页面被推上去 100px', 500, 100, 200],
    ['算出负数时为 0', 800, 20, 0],
  ])('手机上的操作条 / 键盘遮住多少：%s', (_, height, offsetTop, inset) => {
    viewport(height, offsetTop)

    expect(renderHook(useKeyboardInset).result.current).toBe(inset)
  })

  it('手机上的操作条 / 键盘弹出、页面移动时跟着变，离开后不再听', () => {
    const target = viewport(800)
    const removed = vi.spyOn(target, 'removeEventListener')
    const { result, unmount } = renderHook(useKeyboardInset)
    expect(result.current).toBe(0)

    target.height = 500
    act(() => void target.dispatchEvent(new Event('resize')))
    expect(result.current).toBe(300)
    target.offsetTop = 120
    act(() => void target.dispatchEvent(new Event('scroll')))
    expect(result.current).toBe(180)

    unmount()
    expect(removed.mock.calls.map(([type]) => type).sort()).toEqual(['resize', 'scroll'])
  })

  it('手机上的操作条 / 浏览器没有 visualViewport 时为 0', () => {
    vi.stubGlobal('visualViewport', undefined)

    expect(renderHook(useKeyboardInset).result.current).toBe(0)
  })
})
