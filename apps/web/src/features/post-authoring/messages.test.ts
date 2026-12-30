/** Proves: site-language / 写作页面的英文界面 */
import { describe, expect, it } from 'vitest'
import { en, write, zh, type WriteKey } from './messages'

const keys = Object.keys(zh) as WriteKey[]
const holes = (text: string) => [...new Set(text.match(/\{\w+\}/g))].sort()

describe('写作页面的英文界面', () => {
  it('写作页面的英文界面 / 两张表的 key 相同', () => {
    expect(Object.keys(en).sort()).toEqual([...keys].sort())
  })

  it.each(keys)('写作页面的英文界面 / %s 的占位符两边相同', (key) => {
    expect(holes(en[key])).toEqual(holes(zh[key]))
  })

  it.each(keys)('写作页面的英文界面 / %s 的英文不含中文与全角标点', (key) => {
    expect(en[key]).not.toMatch(/[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/)
  })

  it('写作页面的英文界面 / 代入的值原样出现，不再展开', () => {
    expect(write('en', 'lastSaved', { time: '{time} $&' })).toBe('Last saved {time} $&')
    expect(write('zh', 'lastSaved', { time: '12:00' })).toBe('上次保存 12:00')
  })
})
