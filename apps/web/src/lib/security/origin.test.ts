// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { assertSameOrigin } from './origin'

function makeHeaders(origin: string | null): { get(name: string): string | null } {
  return { get: (name: string) => (name.toLowerCase() === 'origin' ? origin : null) }
}

describe('跨站写请求被拒绝 / assertSameOrigin', () => {
  it('Origin 为跨站时返回 {ok:false,status:403}', () => {
    const result = assertSameOrigin(makeHeaders('https://evil.example'), 'https://my-blog.example')
    expect(result).toEqual({ ok: false, status: 403 })
  })

  it('Origin 等于站点时返回 {ok:true}', () => {
    const result = assertSameOrigin(
      makeHeaders('https://my-blog.example'),
      'https://my-blog.example',
    )
    expect(result).toEqual({ ok: true })
  })

  it('缺少 Origin 时返回 {ok:false,status:403}', () => {
    const result = assertSameOrigin(makeHeaders(null), 'https://my-blog.example')
    expect(result).toEqual({ ok: false, status: 403 })
  })
})
