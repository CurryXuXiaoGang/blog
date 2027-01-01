import { describe, expect, it } from 'vitest'
import { en, zh, type DataKey } from './messages'

const WIDE = /[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/
const keys = Object.keys(zh) as DataKey[]

describe('读者数据的中英文文案', () => {
  it.each(keys)('读者数据文案 / %s：英文里没有中文，两边都不是空的', (key) => {
    expect(en[key]).not.toMatch(WIDE)
    expect(zh[key].trim()).not.toBe('')
    expect(en[key].trim()).not.toBe('')
  })
})
