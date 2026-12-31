import { describe, expect, it } from 'vitest'
import { en, zh, type ReactionKey } from './messages'
import { readText } from './readMessages'

const keys = Object.keys(zh) as ReactionKey[]
const holes = (text: string) => [...new Set(text.match(/\{\w+\}/g))].sort()
const WIDE = /[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/

describe('点赞收藏的中英文文案', () => {
  it.each(keys)('%s：占位符两边相同，英文里没有中文', (key) => {
    expect(holes(en[key])).toEqual(holes(zh[key]))
    expect(en[key]).not.toMatch(WIDE)
  })

  it('没有感叹号', () => {
    const all = [zh, en, readText.zh, readText.en].flatMap((table) => Object.values(table))
    expect(all.join('')).not.toMatch(/[!！]/)
  })
})
