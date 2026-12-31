// @vitest-environment node
import { error as nextError, prefixes } from 'next/dist/build/output/log'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { register } from './instrumentation'

describe('站点日志不记请求地址的查询串', () => {
  const original = console.error
  const spy = vi.fn()

  beforeEach(() => {
    spy.mockClear()
    console.error = spy
    register()
  })

  afterEach(() => {
    console.error = original
  })

  // Next's own logger glues its icon onto the message, so the real one is called here.
  it('Next 记请求处理失败时，console.error 收到的地址不含查询串', () => {
    nextError('Failed to handle request for /a?x=q91marker')

    expect(spy).toHaveBeenCalledWith(`${prefixes.error} Failed to handle request for /a`)
  })

  it('Next 记请求处理失败时，搜索地址后面的词不进日志', () => {
    nextError(`Failed to handle request for /search/${encodeURIComponent('绝密词甲')}`)

    expect(spy).toHaveBeenCalledWith(`${prefixes.error} Failed to handle request for /search`)
  })

  it('Next 记转发失败时，地址不含查询串，错误对象原样', () => {
    const err = new Error('connect ECONNREFUSED')
    console.error('Failed to proxy http://127.0.0.1:8000/readyz?x=q91marker', err)

    expect(spy).toHaveBeenCalledWith('Failed to proxy http://127.0.0.1:8000/readyz', err)
  })
})
