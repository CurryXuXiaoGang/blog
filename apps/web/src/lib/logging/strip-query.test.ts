// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { stripQuery } from './strip-query'

describe('站点日志不记请求地址的查询串', () => {
  it('转发失败的日志从问号起截掉', () => {
    expect(stripQuery('Failed to proxy http://127.0.0.1:8000/api/v1/posts?probe=q91marker')).toBe(
      'Failed to proxy http://127.0.0.1:8000/api/v1/posts',
    )
  })

  it('请求处理失败的日志从问号起截掉', () => {
    expect(stripQuery('Failed to handle request for /a?x=1')).toBe(
      'Failed to handle request for /a',
    )
  })

  it('图标前缀与 ANSI 码拼在消息前面时照样截掉', () => {
    expect(
      stripQuery('\u001b[31m\u001b[1m⨯\u001b[22m\u001b[39m Failed to handle request for /a?x=1'),
    ).toBe('\u001b[31m\u001b[1m⨯\u001b[22m\u001b[39m Failed to handle request for /a')
  })

  it('查询串里含多个问号与编码字符时从第一个问号起整段截掉', () => {
    expect(
      stripQuery(
        'Failed to proxy http://127.0.0.1:8000/api/v1/posts?a=q91marker?b=%E4%B8%AD&c=q91tail',
      ),
    ).toBe('Failed to proxy http://127.0.0.1:8000/api/v1/posts')
  })

  it('没有问号或不是这两句日志的参数原样返回', () => {
    const error = new Error('boom?x=1')
    expect(stripQuery('Failed to proxy http://127.0.0.1:8000/api/readyz')).toBe(
      'Failed to proxy http://127.0.0.1:8000/api/readyz',
    )
    expect(stripQuery('读取失败?x=1')).toBe('读取失败?x=1')
    expect(stripQuery(error)).toBe(error)
    expect(stripQuery(undefined)).toBeUndefined()
  })
})
