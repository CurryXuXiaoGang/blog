import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdminPost } from '@/lib/api-client'
import { BLANK, type SaveState } from './saveController'
import SaveStatus, { SaveFailure } from './SaveStatus'
import { renderIn } from './testLang'

const POST: AdminPost = {
  ...BLANK,
  id: '00000000-0000-4000-8000-000000000001',
  status: 'draft',
  language: 'zh',
  version: 1,
  hasUnpublishedChanges: false,
  publicSlug: null,
  publicUrl: null,
  readingMinutes: 1,
  createdAt: '2026-12-20T00:00:00Z',
  publishedAt: null,
  publicUpdatedAt: null,
  savedAt: '2026-12-27T13:30:00Z',
  review: null,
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

describe('按文章状态提供操作：等待审核时还有没保存的字', () => {
  const review = { state: 'pending', submittedAt: '2026-12-27T13:30:00Z', reason: null } as const
  const WAITING = { ...POST, review }
  const LATER = '撤回以后才能保存'
  const base: SaveState = {
    phase: 'unsaved',
    dirty: true,
    post: WAITING,
    fields: BLANK,
    baseVersion: 1,
    unconfirmed: false,
    deleting: false,
    gone: false,
  }

  it.each([
    ['unsaved', false, `尚未保存 ${LATER}`],
    ['failed', false, `保存失败 ${LATER}`],
    // The reason beside it says already that saving failed.
    ['failed', true, LATER],
  ] as const)('等待审核时 / %s（旁边有原因：%s）：写撤回以后才能保存', (phase, explained, text) => {
    render(<SaveStatus state={{ ...base, phase }} explained={explained} />)

    expect(screen.getByRole('status')).toHaveTextContent(new RegExp(`^${text}$`))
  })

  it('等待审核时 / 别处那一版在等待审核，要先选用哪一版：也写', () => {
    render(<SaveStatus state={{ ...base, post: POST, conflict: { theirs: WAITING } }} />)

    expect(screen.getByRole('status')).toHaveTextContent(LATER)
  })

  it('等待审核时 / 英文界面', () => {
    renderIn('en', <SaveStatus state={base} />)

    expect(screen.getByRole('status')).toHaveTextContent(
      /^Not saved yet You can save it after you withdraw the post$/,
    )
  })

  it.each<[string, Partial<SaveState>]>([
    ['没有没保存的字', { dirty: false, phase: 'saved' }],
    ['不在等待审核', { post: POST }],
    ['被退回了', { post: { ...POST, review: { ...review, state: 'returned', reason: '一' } } }],
    ['还没建过', { post: null }],
    ['正在保存', { phase: 'saving' }],
    ['别处那一版已经不在等待审核', { conflict: { theirs: POST } }],
    ['别处删掉了', { gone: true }],
  ])('等待审核时 / %s：不写', (_, over) => {
    render(<SaveStatus state={{ ...base, ...over }} />)

    expect(screen.getByRole('status')).not.toHaveTextContent(LATER)
  })
})

describe('写作页面的英文界面', () => {
  const state = (over: Partial<SaveState>): SaveState => ({
    phase: 'saved',
    dirty: false,
    post: POST,
    fields: BLANK,
    baseVersion: 1,
    unconfirmed: false,
    deleting: false,
    gone: false,
    ...over,
  })

  it.each([
    ['unsaved', POST, 'Not saved yet'],
    ['saving', POST, 'Saving…'],
    ['failed', POST, 'Couldn’t save'],
    ['saved', POST, '✓ Saved 21:30'],
    [
      'saved',
      { ...POST, status: 'published', hasUnpublishedChanges: true },
      '✓ Changes saved 21:30',
    ],
  ] as const)('写作页面的英文界面 / 保存状态 %s %#', (phase, post, text) => {
    vi.setSystemTime('2026-12-27T14:00:00Z')

    renderIn('en', <SaveStatus state={state({ phase, post })} />)

    expect(screen.getByRole('status').textContent).toBe(text)
  })

  it.each([
    [
      { kind: 'validation', errors: [] },
      'Some fields need fixing. It will save again once you fix them.',
    ],
    [{ kind: 'too_large' }, 'This is too long to save. Shorten it, then select “Save draft”.'],
    [
      { kind: 'conflict' },
      'It was changed elsewhere. Choose “Overwrite with mine” or “Use the other version”.',
    ],
    [{ kind: 'not_draft' }, 'It has been published, so it can’t be deleted, only unpublished.'],
    [
      { kind: 'id_in_use' },
      'This post’s ID is already taken. Your text is still here; select “Save draft” again.',
    ],
    [
      { kind: 'server', status: 500 },
      'Something went wrong on the server. Your text is still here; select “Save draft” later.',
    ],
  ] as const)('写作页面的英文界面 / 保存失败的原因 %#', (failure, reason) => {
    renderIn(
      'en',
      <SaveFailure
        failure={failure as never}
        button="Save draft"
        authUrl="https://curryxu.com"
        onRetry={() => {}}
      />,
    )

    expect(screen.getByText(/./, { selector: 'p' }).textContent).toBe(`Couldn’t save: ${reason}`)
  })

  it('写作页面的英文界面 / 操作里有内容不符合要求', () => {
    renderIn(
      'en',
      <SaveFailure
        failure={{ kind: 'validation', errors: [] }}
        what="publishFailed"
        button="Publish"
        authUrl="https://curryxu.com"
        onRetry={() => {}}
      />,
    )

    expect(
      screen.getByText(
        'Couldn’t publish: Some fields need fixing. Fix them, then select “Publish” again.',
      ),
    ).toBeInTheDocument()
  })
})

describe('草稿数量上限', () => {
  it.each([
    ['zh', '保存失败：草稿已达 100 篇，删掉一些再建'],
    ['en', 'Couldn’t save: You already have 100 drafts. Delete some before starting a new one'],
  ] as const)('草稿数量上限 / 到达上限的说明（%s）', (lang, told) => {
    renderIn(
      lang,
      <SaveFailure
        failure={{ kind: 'draft_limit', limit: 100 }}
        button="x"
        authUrl="https://curryxu.com"
        onRetry={() => {}}
      />,
    )

    expect(screen.getByRole('alert').textContent).toBe(told)
  })
})

describe('提交审核与等待审核的原因', () => {
  it.each([
    [
      { kind: 'pending_limit', limit: 3 },
      '最多同时有 3 篇等待审核',
      'Up to 3 posts can wait for review at the same time',
    ],
    [
      { kind: 'submit_limit', limit: 10 },
      '24 小时内最多提交 10 次，从第一次提交算起满 24 小时后恢复',
      'You can submit up to 10 times in the 24 hours after your first submission. You can submit again once those 24 hours are over',
    ],
    [
      // 14:20:30 in Shanghai on the day after: never a minute too early
      { kind: 'submit_limit', limit: 10, until: Date.parse('2026-12-28T06:20:30Z') },
      '24 小时内最多提交 10 次，2026-12-28 14:21 以后可以再提交',
      'You can submit up to 10 times in the 24 hours after your first submission. You can submit again after 2026-12-28 14:21',
    ],
    [{ kind: 'nothing_to_review' }, '没有需要审核的修改', 'There are no changes to review'],
    [
      { kind: 'owner_publishes' },
      '站长的文章直接发布，不用审核',
      'The site owner’s posts are published directly, without review',
    ],
    [
      { kind: 'review_required' },
      '文章要先提交审核，通过后才公开',
      'Posts must be submitted for review and are public only once approved',
    ],
    [{ kind: 'not_under_review' }, '文章不在等待审核', 'This post isn’t waiting for review'],
    [
      { kind: 'under_review' },
      '文章在等待审核，撤回后才能修改或删除',
      'This post is waiting for review. Withdraw it to edit or delete it',
    ],
  ] as const)('提交次数上限与等待审核时不能改 / 两种语言的说明：%j', (failure, zh, en) => {
    const shown = (lang: 'zh' | 'en', what?: 'submitFailed') => {
      const { unmount } = renderIn(
        lang,
        <SaveFailure
          failure={failure}
          {...(what && { what })}
          button="x"
          authUrl="https://curryxu.com"
          onRetry={() => {}}
        />,
      )
      const text = screen.getByRole('alert').textContent
      unmount()
      return text
    }

    expect(shown('zh')).toBe(`保存失败：${zh}`)
    expect(shown('en')).toBe(`Couldn’t save: ${en}`)
    expect(shown('zh', 'submitFailed')).toBe(`提交审核失败：${zh}`)
    expect(shown('en', 'submitFailed')).toBe(`Couldn’t submit for review: ${en}`)
  })
})

describe('写请求的频率上限与每天新建草稿的上限', () => {
  const TOO_FAST = { kind: 'too_fast', seconds: 40 } as const
  const DAILY = { kind: 'daily_draft_limit', limit: 50, seconds: 3600 } as const

  it.each([
    ['zh', TOO_FAST, undefined, '保存失败：写得太快，40 秒后自动再保存'],
    ['en', TOO_FAST, undefined, 'Couldn’t save: Saving too often. It will save again in 40\u00a0s'],
    ['zh', TOO_FAST, 'publishFailed', '发布失败：操作太快，40 秒后再试'],
    [
      'en',
      TOO_FAST,
      'publishFailed',
      'Couldn’t publish: Too many changes at once. Try again in 40\u00a0s',
    ],
    ['zh', { ...TOO_FAST, seconds: 0 }, undefined, '保存失败：写得太快，1 秒后自动再保存'],
    ['zh', DAILY, undefined, '保存失败：今天新建的草稿已达 50 篇，明天 00:00 后恢复'],
    [
      'en',
      DAILY,
      undefined,
      'Couldn’t save: You’ve reached today’s limit of 50 new drafts. You can start new ones after 00:00 tomorrow',
    ],
  ] as const)('写请求的频率上限 / 说明到了哪个上限（%s，%o，%s）', (lang, failure, what, told) => {
    renderIn(
      lang,
      <SaveFailure
        failure={failure}
        {...(what && { what })}
        button="x"
        authUrl="https://curryxu.com"
        onRetry={() => {}}
      />,
    )

    expect(screen.getByRole('alert').textContent).toBe(told)
  })
})

describe('上线期间新旧版本混用仍能写作', () => {
  it.each([
    ['zh', '保存失败：服务器出了问题。内容还在，请稍后点“x”。'],
    [
      'en',
      'Couldn’t save: Something went wrong on the server. Your text is still here; select “x” later.',
    ],
  ] as const)('新页面配旧后端 / 拒收语言时说是服务器出了问题（%s）', (lang, told) => {
    // All an API from before the field says of it (core/problem.py, extra_forbidden).
    const errors = [{ field: 'body', code: 'invalid_format', message: '格式不正确' }]
    renderIn(
      lang,
      <SaveFailure
        failure={{ kind: 'validation', errors }}
        button="x"
        authUrl="https://curryxu.com"
        onRetry={() => {}}
      />,
    )

    expect(screen.getByRole('alert').textContent).toBe(told)
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument()
  })

  it('新页面配旧后端 / 认识的项照列，不认识的不列', () => {
    const errors = [
      { field: 'body', code: 'invalid_format', message: '格式不正确' },
      { field: 'title', code: 'too_long', message: '最多 120 个字符' },
    ]
    renderIn(
      'zh',
      <SaveFailure
        failure={{ kind: 'validation', errors }}
        button="x"
        authUrl="https://curryxu.com"
        onRetry={() => {}}
      />,
    )

    expect(screen.getByRole('listitem').textContent).toMatch(/^标题：/)
  })
})
