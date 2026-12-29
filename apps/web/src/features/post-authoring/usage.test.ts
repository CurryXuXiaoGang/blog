import { describe, expect, it } from 'vitest'
import { sizeText, usageHints } from './usage'

const GB = 1024 ** 3
const usage = (totalBytes: number, todayCount: number) => ({
  totalBytes,
  totalLimitBytes: 2 * GB,
  todayCount,
  dailyLimit: 50,
})

describe('上传上限 / 达到八成时提示', () => {
  it.each([
    [usage(1.6 * GB - 1, 39), []],
    [usage(0, 40), ['今天已传 40 张，上限 50 张']],
    [usage(1.649 * GB, 0), ['图片已用 1.64 GB，上限 2 GB']],
    [usage(2 * GB - 1, 50), ['今天已传 50 张，上限 50 张', '图片已用 1.99 GB，上限 2 GB']],
    [{ ...usage(900 * 1024 ** 2, 0), totalLimitBytes: GB }, ['图片已用 900 MB，上限 1 GB']],
  ])('%o', (given, hints) => {
    expect(usageHints(given)).toEqual(hints)
  })
})

describe('图片页 / 已用总量的写法', () => {
  it.each([
    [0, '0 MB'],
    [1, '不到 1 MB'],
    [1024 ** 2 - 1, '不到 1 MB'],
    [1024 ** 2, '1 MB'],
  ])('%i 字节', (bytes, text) => {
    expect(sizeText(bytes)).toBe(text)
  })
})
