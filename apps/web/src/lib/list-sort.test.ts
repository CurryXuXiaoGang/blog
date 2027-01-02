import { describe, expect, it } from 'vitest'
import { followingOf, hotRequested, sortsOf } from './list-sort'

describe('最新与最热页签', () => {
  it.each([
    [undefined, false],
    ['hot', true],
    ['latest', null],
    ['likes', null],
    ['Hot', null],
    ['x', null],
    ['', null],
    [['hot'], null],
    [['hot', 'hot'], null],
  ])('最新与最热页签 / 每份列表一个地址：sort=%j → %j', (raw, expected) => {
    expect(hotRequested(raw)).toBe(expected)
  })

  it('最新与最热页签 / 关着：没有 sorts 的回应什么都不提供', () => {
    expect(sortsOf(undefined)).toEqual([])
    expect(sortsOf({})).toEqual([])
    expect(sortsOf({ sorts: ['latest', 'likes'] })).toEqual(['latest', 'likes'])
  })
})

describe('喜欢页签', () => {
  it('喜欢页签 / 接口给出开没开：没有 following 的回应按关着处理', () => {
    expect(followingOf(undefined)).toBe(false)
    expect(followingOf({})).toBe(false)
    expect(followingOf({ following: false })).toBe(false)
    expect(followingOf({ following: true })).toBe(true)
  })
})
