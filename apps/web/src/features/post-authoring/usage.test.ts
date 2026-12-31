import { describe, expect, it } from 'vitest'
import { write } from './messages'
import { sizeText, usageHints } from './usage'
import type { Translate } from './useWriteText'

const zh: Translate = (key, values) => write('zh', key, values)
const en: Translate = (key, values) => write('en', key, values)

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
    expect(usageHints(given, zh)).toEqual(hints)
  })
})

describe('上传上限 / 受邀作者的上限写成 MB', () => {
  const invited = (totalBytes: number, todayCount: number) => ({
    totalBytes,
    totalLimitBytes: 200 * 1024 ** 2,
    todayCount,
    dailyLimit: 20,
  })

  it('两句八成提示', () => {
    const full = invited(160 * 1024 ** 2, 16)
    expect(usageHints(full, zh)).toEqual([
      '今天已传 16 张，上限 20 张',
      '图片已用 160 MB，上限 200 MB',
    ])
    expect(usageHints(full, en)).toEqual([
      '16 of 20 uploads used today',
      'Images use 160 MB of 200 MB',
    ])
  })

  it('不到八成不提示', () => {
    expect(usageHints(invited(160 * 1024 ** 2 - 1, 15), zh)).toEqual([])
  })
})

describe('图片页 / 已用总量的写法', () => {
  it.each([
    [0, '0 MB'],
    [1, '不到 1 MB'],
    [1024 ** 2 - 1, '不到 1 MB'],
    [1024 ** 2, '1 MB'],
  ])('%i 字节', (bytes, text) => {
    expect(sizeText(bytes, zh)).toBe(text)
  })
})

describe('写作页面的英文界面 / 图片页：用量写法', () => {
  it.each([
    [0, '0 MB'],
    [1, 'under 1 MB'],
    [1024 ** 2 - 1, 'under 1 MB'],
    [12 * 1024 ** 2, '12 MB'],
    [2 * GB - 1, '1.99 GB'],
  ])('%i 字节', (bytes, text) => {
    expect(sizeText(bytes, en)).toBe(text)
  })

  it('两句八成提示', () => {
    expect(usageHints(usage(2 * GB - 1, 50), en)).toEqual([
      '50 of 50 uploads used today',
      'Images use 1.99 GB of 2 GB',
    ])
  })
})
