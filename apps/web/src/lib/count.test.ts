import { describe, expect, it } from 'vitest'
import { shortCount } from './count'

describe('列表每项的内容', () => {
  it.each([
    [0, '0'],
    [999, '999'],
    [1000, '1k'],
    [1999, '1.9k'],
    [9999, '9.9k'],
    [10000, '10k'],
    [12345, '12k'],
    [999950, '999k'],
    [999999, '999k'],
    [1000000, '1m'],
    [1250000, '1.2m'],
  ])('大数字的写法 %i', (n, text) => {
    expect(shortCount(n)).toBe(text)
  })
})
