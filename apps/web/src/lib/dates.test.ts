import { describe, it, expect } from 'vitest'
import { formatDate } from './dates'

describe('首页最新文章列表', () => {
  it('首页最新文章列表 / 日期按上海时区', () => {
    expect(formatDate('2026-12-26T17:00:00Z')).toBe('2026-12-27')
  })
})
