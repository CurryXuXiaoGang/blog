import { describe, expect, it } from 'vitest'
import { descriptions } from './page-descriptions'

const WIDE = /[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/
const { zh, en } = descriptions
const keys = Object.keys(zh) as (keyof typeof zh)[]

describe('页面简介的中英文文案', () => {
  it.each(keys)('页面简介 / %s：英文里没有中文，两边都不是空的', (key) => {
    expect(en[key]).not.toMatch(WIDE)
    expect(zh[key].trim()).not.toBe('')
    expect(en[key].trim()).not.toBe('')
  })
})
