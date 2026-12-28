// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'
import { register } from './instrumentation'

describe('站点日志不记请求地址的查询串', () => {
  it('启动后 console.error 收到的地址不含查询串，其他参数原样', () => {
    const original = console.error
    const spy = vi.fn()
    console.error = spy
    try {
      register()
      const err = new Error('connect ECONNREFUSED')
      console.error(' ⨯', 'Failed to handle request for /a?x=q91marker', err)

      expect(spy).toHaveBeenCalledWith(' ⨯', 'Failed to handle request for /a', err)
    } finally {
      console.error = original
    }
  })
})
