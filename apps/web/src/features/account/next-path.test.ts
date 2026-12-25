import { describe, it, expect } from 'vitest'
import { sanitizeNextPath, resetLoginPath } from './next-path'

describe('登录后的去向 / sanitizeNextPath', () => {
  it('以单个斜杠开头的站内路径原样返回', () => {
    expect(sanitizeNextPath('/account')).toBe('/account')
  })

  it('含查询参数的站内路径原样返回', () => {
    expect(sanitizeNextPath('/account?x=1')).toBe('/account?x=1')
  })

  it('站外地址被忽略：https 绝对 URL 返回 "/"', () => {
    expect(sanitizeNextPath('https://evil.example/')).toBe('/')
  })

  it('以双斜杠开头的地址被忽略：//evil.example 返回 "/"', () => {
    expect(sanitizeNextPath('//evil.example')).toBe('/')
  })

  it('以反斜杠为第二字符的地址返回 "/"', () => {
    // Uses escape sequence so the source file contains no literal control char
    expect(sanitizeNextPath('/\\evil.example')).toBe('/')
  })

  it('null 返回 "/"', () => {
    expect(sanitizeNextPath(null)).toBe('/')
  })

  it('undefined 返回 "/"', () => {
    expect(sanitizeNextPath(undefined)).toBe('/')
  })

  it('空串返回 "/"', () => {
    expect(sanitizeNextPath('')).toBe('/')
  })

  it('含换行符（U+000A）的路径返回 "/"', () => {
    // \n is a control character (U+000A), must be rejected
    expect(sanitizeNextPath('/path\ninjection')).toBe('/')
  })

  it('含 NUL 字符（U+0000）的路径返回 "/"', () => {
    // \x00 is a control character, must be rejected
    expect(sanitizeNextPath('/path\x00injection')).toBe('/')
  })

  it('含 DEL 字符（U+007F）的路径返回 "/"', () => {
    expect(sanitizeNextPath('/path\x7finjection')).toBe('/')
  })

  it('512 个字符的路径原样返回', () => {
    const p = '/' + 'a'.repeat(511)
    expect(sanitizeNextPath(p)).toBe(p)
  })

  it('513 个字符的路径返回 "/"', () => {
    const p = '/' + 'a'.repeat(512)
    expect(sanitizeNextPath(p)).toBe('/')
  })

  it.each([123, true, {}, ['/account'], ['//evil.example']])(
    'next 不是文字（%j）返回 "/"',
    (value) => {
      expect(sanitizeNextPath(value)).toBe('/')
    },
  )
})

describe('重置成功后回到登录页 / resetLoginPath', () => {
  it('缺失时返回 /login?reset=1', () => {
    expect(resetLoginPath(undefined)).toBe('/login?reset=1')
  })

  it('"/" 时返回 /login?reset=1', () => {
    expect(resetLoginPath('/')).toBe('/login?reset=1')
  })

  it('"/account" 时返回 /login?reset=1&next=%2Faccount', () => {
    expect(resetLoginPath('/account')).toBe('/login?reset=1&next=%2Faccount')
  })

  it('"//evil.example" 时返回 /login?reset=1', () => {
    expect(resetLoginPath('//evil.example')).toBe('/login?reset=1')
  })
})
