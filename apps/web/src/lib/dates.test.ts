import { describe, it, expect } from 'vitest'
import { formatDate, formatDateTime, formatDateTimeSeconds, formatTime } from './dates'

describe('首页最新文章列表', () => {
  it('首页最新文章列表 / 日期按上海时区', () => {
    expect(formatDate('2026-12-26T17:00:00Z')).toBe('2026-12-27')
  })
})

describe('文章管理列表', () => {
  it.each([
    ['2026-12-27T13:30:00Z', '2026-12-27 21:30'],
    // Midnight in Shanghai is written 00, not 24.
    ['2026-12-26T16:05:00Z', '2026-12-27 00:05'],
  ])('文章管理列表 / %s 按上海时区显示到分钟', (iso, shown) => {
    expect(formatDateTime(iso)).toBe(shown)
  })
})

describe('自动保存与手动保存', () => {
  it('自动保存与手动保存 / 停止输入后自动保存：保存时间按上海时区只写时分', () => {
    expect(formatTime('2026-12-27T13:30:00Z')).toBe('21:30')
  })
})

describe('停掉与恢复写作', () => {
  it('停掉与恢复写作 / 停写时间按上海时区写到秒', () => {
    expect(formatDateTimeSeconds('2027-01-05T06:03:22Z')).toBe('2027-01-05 14:03:22')
    expect(formatDateTimeSeconds('2027-01-04T16:00:07+00:00')).toBe('2027-01-05 00:00:07')
  })
})
