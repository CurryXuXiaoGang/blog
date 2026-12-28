import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdminPost } from '@/lib/api-client'
import { BLANK, type SaveState } from './saveController'
import SaveStatus from './SaveStatus'

const POST: AdminPost = {
  ...BLANK,
  id: '00000000-0000-4000-8000-000000000001',
  status: 'draft',
  version: 1,
  hasUnpublishedChanges: false,
  publicSlug: null,
  publicUrl: null,
  readingMinutes: 1,
  createdAt: '2026-12-20T00:00:00Z',
  publishedAt: null,
  publicUpdatedAt: null,
  savedAt: '2026-12-27T13:30:00Z',
}

function show(over: Partial<AdminPost>) {
  const state: SaveState = {
    phase: 'saved',
    dirty: false,
    post: { ...POST, ...over },
    fields: BLANK,
    baseVersion: 1,
    unconfirmed: false,
    deleting: false,
    gone: false,
  }
  render(<SaveStatus state={state} />)
  return screen.getByRole('status')
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('自动保存与手动保存', () => {
  // 16:00 UTC is midnight in Asia/Shanghai.
  it.each([
    ['当天', '2026-12-27T13:30:00Z', '2026-12-27T15:59:59Z', '已保存 21:30'],
    ['过了北京时间零点', '2026-12-27T13:30:00Z', '2026-12-27T16:00:00Z', '已保存 2026-12-27 21:30'],
    ['UTC 不同天、北京时间同一天', '2026-12-26T16:00:00Z', '2026-12-27T01:00:00Z', '已保存 00:00'],
    ['去年的同一天', '2025-12-27T13:30:00Z', '2026-12-27T14:00:00Z', '已保存 2025-12-27 21:30'],
  ])('自动保存与手动保存 / 保存时间不是今天就带日期：%s', (_, savedAt, now, text) => {
    vi.setSystemTime(now)

    expect(show({ savedAt }).textContent).toBe(`✓ ${text}`)
  })

  it('自动保存与手动保存 / 保存时间不是今天就带日期：已发布文章的修改', () => {
    vi.setSystemTime('2026-12-28T02:00:00Z')

    expect(show({ status: 'published', hasUnpublishedChanges: true }).textContent).toBe(
      '✓ 修改已保存 2026-12-27 21:30',
    )
  })

  it('自动保存与手动保存 / 保存时间不是今天就带日期：页面开着过了零点', () => {
    vi.setSystemTime('2026-12-27T15:59:00Z')
    const status = show({})
    expect(status.textContent).toBe('✓ 已保存 21:30')

    act(() => vi.advanceTimersByTime(60_000))

    expect(status.textContent).toBe('✓ 已保存 2026-12-27 21:30')
  })
})
