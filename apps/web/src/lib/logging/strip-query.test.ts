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

  const upper = encodeURIComponent('绝密词甲')
  const words = [upper, upper.toLowerCase(), '绝密词甲']

  it.each([
    '/W',
    '/W/deeper',
    '/W/',
    '/W?page=1',
    '//W',
    '%2FW',
    '%2fW',
    '%252FW',
    '%5CW',
    '\\W',
    '%3Fq=W',
    '#W',
    '%23W',
    '/W%',
    '/%ZZW',
    '/../W',
  ])('搜索地址后面的 %s 不进日志', (rest) => {
    for (const word of words) {
      const tail = rest.replace('W', word)
      expect(stripQuery(`Failed to proxy http://127.0.0.1:8000/api/v1/search${tail}`)).toBe(
        'Failed to proxy http://127.0.0.1:8000/api/v1/search',
      )
      expect(stripQuery(`⨯ Failed to handle request for /api/v1/search${tail}`)).toBe(
        '⨯ Failed to handle request for /api/v1/search',
      )
      expect(stripQuery(`⨯ Failed to handle request for /search${tail}`)).toBe(
        '⨯ Failed to handle request for /search',
      )
    }
  })

  it.each([
    ['/api/v1//search/W', '/api/v1/search'],
    ['//api/v1/search/W', '/api/v1/search'],
    ['/API/V1/Search/W', '/api/v1/search'],
    ['/api/v1/%73earch/W', '/api/v1/search'],
    ['/api/v1/x/../search/W', '/api/v1/search'],
    ['//search/W', '/search'],
    ['/Search/W', '/search'],
    ['/%73earch/W', '/search'],
    ['/x/%2E%2E/search/W', '/search'],
  ])('搜索地址写成 %s 时同样截掉', (path, kept) => {
    for (const word of words) {
      expect(stripQuery(`Failed to handle request for ${path.replace('W', word)}`)).toBe(
        `Failed to handle request for ${kept}`,
      )
    }
  })

  it.each([
    '/search',
    '/search/',
    '/api/v1/search/',
    '/searches/abc',
    '/search-old/abc',
    '/api/v1/searches/abc',
    '/api/v1/posts/search/abc',
    '/posts/search/abc',
    '/posts/%E7%BB%9D%2Fabc/',
    '/posts//abc%20d',
  ])('别的地址 %s 原样记', (path) => {
    const proxied = `Failed to proxy http://127.0.0.1:8000${path}`
    const handled = `Failed to handle request for ${path}`
    expect(stripQuery(proxied)).toBe(proxied)
    expect(stripQuery(handled)).toBe(handled)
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
