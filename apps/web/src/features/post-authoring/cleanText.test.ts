import { describe, expect, it } from 'vitest'
import { cleanBody, cleanLine } from './cleanText'

describe('输入内容里存不进去的字符', () => {
  it.each([
    ['换行与制表各成一个空格，其他控制字符去掉', '甲\r\n乙\t丙\x07', '甲 乙 丙'],
    ['单独的回车与换行各算一个', 'a\rb\nc', 'a b c'],
    ['U+2028 也算换行', 'a\u2028b', 'a b'],
    ['U+0085、竖向制表与换页也算换行', 'a\x85b\vc\fd', 'a b c d'],
    ['DEL 与 C1 控制字符去掉', 'a\x7f\x9fb', 'ab'],
    ['表情保留，单独的代理项去掉', '😀\ud800', '😀'],
  ])('输入内容里存不进去的字符 / 单行：%s', (_, typed, kept) => {
    expect(cleanLine(typed)).toBe(kept)
  })

  it('输入内容里存不进去的字符 / 正文只去掉 NUL 与单独的代理项', () => {
    expect(cleanBody('a\r\n\tb\x00\x0c\udc00')).toBe('a\r\n\tb\x0c')
    expect(cleanBody('😀')).toBe('😀')
  })
})
