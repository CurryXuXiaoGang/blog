import * as client from '@/lib/api-client'
import { describe, expect, it } from 'vitest'

describe('客户端', () => {
  it('导出 healthz 与 readyz 函数', () => {
    expect(typeof client.healthz).toBe('function')
    expect(typeof client.readyz).toBe('function')
  })
})
