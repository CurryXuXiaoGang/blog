import * as client from '@/lib/api-client'
import { describe, expect, it } from 'vitest'

describe('客户端', () => {
  it('导出 healthz 与 readyz 函数', () => {
    expect(typeof client.healthz).toBe('function')
    expect(typeof client.readyz).toBe('function')
  })

  it('公开文章详情接口:导出 listPosts 与 getPost 函数', () => {
    expect(typeof client.listPosts).toBe('function')
    expect(typeof client.getPost).toBe('function')
  })
})
