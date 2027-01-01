import { describe, expect, it } from 'vitest'
import { en, zh, type MessageKey } from './messages'

const WIDE = /[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/
// The language button names the other language in that language, checked on its own below
const keys = (Object.keys(zh) as MessageKey[]).filter((key) => key !== 'otherLanguage')

describe('公共界面的中英文文案', () => {
  it.each(keys)('界面文案 / %s：英文里没有中文，两边都不是空的', (key) => {
    expect(en[key]).not.toMatch(WIDE)
    expect(zh[key].trim()).not.toBe('')
    expect(en[key].trim()).not.toBe('')
  })

  it('界面文案 / otherLanguage：语言按钮写的是另一种语言的名字', () => {
    expect(en.otherLanguage).toBe('中文')
    expect(zh.otherLanguage).toBe('English')
  })
})
