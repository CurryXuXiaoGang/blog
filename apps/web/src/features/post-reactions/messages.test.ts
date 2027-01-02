import { describe, expect, it } from 'vitest'
import { en, zh, type ReactionKey } from './messages'
import { readText } from './readMessages'

const keys = Object.keys(zh) as ReactionKey[]
const holes = (text: string) => [...new Set(text.match(/\{\w+\}/g))].sort()

describe('点赞收藏的中英文文案', () => {
  it.each(keys)('%s：占位符两边相同', (key) => {
    expect(holes(en[key])).toEqual(holes(zh[key]))
  })

  it('没有感叹号', () => {
    const all = [zh, en, readText.zh, readText.en].flatMap((table) => Object.values(table))
    expect(all.join('')).not.toMatch(/[!！]/)
  })
})
