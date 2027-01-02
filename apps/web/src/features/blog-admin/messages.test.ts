/** Proves: site-language（后台的文字中英都有） */
import { describe, expect, it } from 'vitest'
import { en, zh, type AdminKey } from './messages'

const keys = Object.keys(zh) as AdminKey[]
const holes = (text: string) => [...new Set(text.match(/\{\w+\}/g))].sort()

describe('后台的英文界面', () => {
  it('后台的英文界面 / 两张表的 key 相同', () => {
    expect(Object.keys(en).sort()).toEqual([...keys].sort())
  })

  it.each(keys)('后台的英文界面 / %s 的占位符两边相同', (key) => {
    expect(holes(en[key])).toEqual(holes(zh[key]))
  })

  it.each(keys)('后台的英文界面 / %s 的英文不含中文与全角标点', (key) => {
    expect(en[key]).not.toMatch(/[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/)
  })
})
