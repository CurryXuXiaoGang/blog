import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useCooldown } from './useCooldown'

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('useCooldown', () => {
  it('初始 label 为「获取验证码」，secondsLeft 为 0', () => {
    const { result } = renderHook(() => useCooldown())
    expect(result.current.label).toBe('获取验证码')
    expect(result.current.secondsLeft).toBe(0)
  })

  it('start(60) 后 label 为「60 秒后重发」', () => {
    const { result } = renderHook(() => useCooldown())
    act(() => {
      result.current.start(60)
    })
    expect(result.current.label).toBe('60 秒后重发')
    expect(result.current.secondsLeft).toBe(60)
  })

  it('推进 1 秒变「59 秒后重发」', () => {
    const { result } = renderHook(() => useCooldown())
    act(() => {
      result.current.start(60)
    })
    act(() => {
      vi.advanceTimersByTime(1000)
    })
    expect(result.current.label).toBe('59 秒后重发')
    expect(result.current.secondsLeft).toBe(59)
  })

  it('推进到 60 秒恢复「获取验证码」', () => {
    const { result } = renderHook(() => useCooldown())
    act(() => {
      result.current.start(60)
    })
    act(() => {
      vi.advanceTimersByTime(60000)
    })
    expect(result.current.label).toBe('获取验证码')
    expect(result.current.secondsLeft).toBe(0)
  })

  it('start(1) 进入倒计时', () => {
    const { result } = renderHook(() => useCooldown())
    act(() => {
      result.current.start(1)
    })
    expect(result.current.secondsLeft).toBe(1)
    act(() => {
      vi.advanceTimersByTime(1000)
    })
    expect(result.current.secondsLeft).toBe(0)
  })

  it('start(1800) 不进入倒计时，label 仍为「获取验证码」', () => {
    const { result } = renderHook(() => useCooldown())
    act(() => {
      result.current.start(1800)
    })
    expect(result.current.label).toBe('获取验证码')
    expect(result.current.secondsLeft).toBe(0)
  })

  it('start(0) 不进入倒计时', () => {
    const { result } = renderHook(() => useCooldown())
    act(() => {
      result.current.start(0)
    })
    expect(result.current.secondsLeft).toBe(0)
  })

  it('start(61) 不进入倒计时', () => {
    const { result } = renderHook(() => useCooldown())
    act(() => {
      result.current.start(61)
    })
    expect(result.current.secondsLeft).toBe(0)
  })
})
