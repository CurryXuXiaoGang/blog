/** What writers other than the site owner are offered: they submit, and withdraw (post-review). */
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdminFailure, AdminPost } from '@/lib/admin-api'
import type { Lang } from '@/lib/i18n/lang'
import Actions from './Actions'
import { IsOwner } from './isOwner'
import { BLANK, type SaveController, type SaveState } from './saveController'
import { renderIn } from './testLang'
import { useHeading } from './useHeading'

const flush = vi.fn<SaveController['flush']>()
const perform = vi.fn<SaveController['act']>()
const controller = { flush, act: perform } as unknown as SaveController

const FIELDS = {
  title: '示例',
  summary: '一句话',
  slug: 'my-post',
  bodyMarkdown: '正文',
  tags: [],
  language: 'zh' as const,
}
const AT = '2026-12-27T13:30:00Z'
const PENDING = { state: 'pending', submittedAt: AT, reason: null } as const
const RETURNED = { state: 'returned', submittedAt: AT, reason: '请注明出处' } as const

function post(over: Partial<AdminPost> = {}): AdminPost {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    ...FIELDS,
    status: 'draft',
    version: 1,
    hasUnpublishedChanges: false,
    publicSlug: null,
    publicUrl: null,
    readingMinutes: 1,
    createdAt: '2026-12-20T00:00:00Z',
    publishedAt: null,
    publicUpdatedAt: null,
    savedAt: AT,
    review: null,
    ...over,
  }
}

const ONLINE = { publicSlug: 'my-post', publishedAt: '2026-12-20T00:00:00Z' }
const DRAFT = post()
const WAITING = post({ review: PENDING })
const BACK = post({ review: RETURNED })
const PUBLISHED = post({ ...ONLINE, status: 'published' })
const CHANGED = { ...PUBLISHED, hasUnpublishedChanges: true }
const CHANGED_WAITING = { ...CHANGED, review: PENDING }
const OFFLINE = post({ ...ONLINE, status: 'unpublished' })
const APPROVED = post({ ...ONLINE, status: 'published', version: 2 })

const saved = (from: AdminPost | null, over: Partial<SaveState> = {}): SaveState => ({
  phase: from ? 'saved' : 'unsaved',
  dirty: false,
  post: from,
  fields: from ? FIELDS : BLANK,
  baseVersion: from?.version ?? null,
  unconfirmed: false,
  deleting: false,
  gone: false,
  ...over,
})

/** As on the editing page: a title above, and the state passed down anew at every change. */
function Page({ state, isOwner = false }: { state: SaveState; isOwner?: boolean }) {
  const [ref, heading] = useHeading()
  return (
    <IsOwner value={isOwner}>
      <h1 ref={ref} tabIndex={-1}>
        编辑文章
      </h1>
      <Actions
        controller={controller}
        state={state}
        blocked={false}
        backupFailed={false}
        onDeleted={() => {}}
        heading={heading}
        authUrl="https://curryxu.com"
      />
    </IsOwner>
  )
}

function show(state: SaveState, lang: Lang = 'zh') {
  const view = renderIn(lang, <Page state={state} />)
  return { update: (now: SaveState) => view.rerender(<Page state={now} />) }
}

const names = () => screen.getAllByRole('button').map((button) => button.textContent)
const button = (name: string) => screen.getByRole('button', { name })
const click = (name: string) => fireEvent.click(button(name))
const dialog = () => screen.getByRole('dialog')
const answer = async (name: string) => {
  fireEvent.click(within(dialog()).getByRole('button', { name }))
  await act(async () => {})
}

const CONFLICT: AdminFailure = { kind: 'conflict', version: 2, savedAt: AT, status: 'published' }

/** Asks for the action and agrees; the page has become `after` by the time it is answered. */
async function agree(name: string, from: SaveState, after: SaveState, ok: boolean) {
  const { update } = show(from)
  perform.mockImplementation(async () => {
    update(after)
    return ok ? { ok, data: after.post! } : { ok, failure: CONFLICT }
  })
  click(name)
  await answer(name)
  return { update }
}

beforeEach(() => {
  vi.resetAllMocks()
  perform.mockResolvedValue({ ok: true, data: WAITING })
})

describe('按文章状态提供操作：其他作者', () => {
  it.each([
    ['新文章', null, ['提交审核', '保存草稿']],
    ['草稿', DRAFT, ['提交审核', '保存草稿', '删除草稿']],
    ['被退回的新文章', BACK, ['提交审核', '保存草稿', '删除草稿']],
    ['已发布', CHANGED, ['提交审核', '保存修改', '放弃修改', '下线']],
    ['已下线', OFFLINE, ['提交审核', '保存修改', '放弃修改']],
    ['等待审核的新文章', WAITING, ['撤回']],
    ['已发布文章的修改在等待审核', CHANGED_WAITING, ['撤回', '下线']],
    ['下线后又提交的', { ...OFFLINE, review: PENDING }, ['撤回']],
  ])('按文章状态提供操作 / 其他作者：%s', (_, from, expected) => {
    show(saved(from))

    expect(names()).toEqual(expected)
  })

  it('按文章状态提供操作 / 站长的按钮不变', () => {
    render(<Page state={saved(CHANGED)} isOwner />)

    expect(names()).toEqual(['更新', '保存修改', '放弃修改', '下线'])
  })

  it('没有修改时 / 其他作者：「提交审核」「放弃修改」不可用，原因不提更新', () => {
    show(saved(PUBLISHED))

    for (const name of ['提交审核', '放弃修改']) {
      expect(button(name)).toBeDisabled()
      expect(button(name)).toHaveAccessibleDescription('没有新的修改')
    }
    expect(button('下线')).toBeEnabled()
  })

  it('下线后再公开 / 没有改内容的下线文章可以提交', () => {
    show(saved(OFFLINE))

    expect(button('提交审核')).toBeEnabled()
    expect(button('放弃修改')).toBeDisabled()
  })

  it('没有修改时 / 输入框里有没添加的标签：「提交审核」可以点', () => {
    renderIn(
      'zh',
      <IsOwner value={false}>
        <Actions
          controller={controller}
          state={saved(PUBLISHED)}
          blocked={false}
          tagPending
          backupFailed={false}
          onDeleted={() => {}}
          heading={{ focus() {}, rescue() {} }}
          authUrl="https://curryxu.com"
        />
      </IsOwner>,
    )

    expect(button('提交审核')).toBeEnabled()
  })

  it('等待审核时 / 下线后没改内容就提交的：不写没有新的修改', () => {
    show(saved({ ...OFFLINE, review: PENDING }))

    expect(screen.queryByText('没有新的修改')).toBeNull()
  })

  it('等待审核时 / 有没保存的字也能撤回，不写会自动保存', () => {
    show(saved(WAITING, { phase: 'failed', dirty: true, failure: { kind: 'under_review' } }))

    expect(button('撤回')).toBeEnabled()
    expect(screen.queryByText(/自动保存/)).toBeNull()
  })

  it('空白文章点「提交审核」：提示先写内容，不说发布', () => {
    show(saved(null))
    click('提交审核')

    expect(screen.getByRole('alert')).toHaveTextContent(/^先写点内容再提交$/)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('缺字段 / 原因写提交前必须填写', () => {
    const errors = [{ field: 'summary', code: 'required', message: '发布前必须填写' }]
    const failure: AdminFailure = { kind: 'validation', errors }
    show(saved(DRAFT, { action: { kind: 'submit', failure, unsure: false, fields: FIELDS } }))

    expect(screen.getByRole('alert')).toHaveTextContent(
      '提交审核失败：有内容不符合要求，改好后再点“提交审核”。摘要：提交审核前必须填写',
    )
  })
})

describe('按文章状态提供操作：提交与撤回的确认', () => {
  it.each([
    ['提交审核', 'submit', DRAFT, '提交审核？', '先不提交'],
    ['撤回', 'withdraw', WAITING, '撤回这次提交？', '先不撤回'],
  ] as const)('%s：确认后才做，取消不发请求', async (name, kind, from, title, cancel) => {
    const seen = saved(from)
    show(seen)
    click(name)
    expect(screen.getByRole('dialog', { name: title })).toBeInTheDocument()
    await answer(cancel)
    expect(perform).not.toHaveBeenCalled()

    click(name)
    await answer(name)

    expect(perform.mock.calls).toEqual([[kind, seen]])
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('提交审核 / 确认框写明要等站长通过才公开、等待期间不能改', () => {
    show(saved(DRAFT))
    click('提交审核')

    expect(dialog()).toHaveTextContent('提交后要等站长通过才公开，等待期间不能改')
  })

  it('等待审核时下线 / 确认框写明等待审核的修改一起撤回', () => {
    show(saved(CHANGED_WAITING))
    click('下线')

    expect(dialog()).toHaveTextContent('正在等待审核的修改会一起撤回')
    expect(dialog()).toHaveTextContent('再公开要重新提交审核')
    expect(dialog()).not.toHaveTextContent('可以再发布')
  })

  it.each([
    ['提交审核', DRAFT, WAITING],
    ['撤回', WAITING, DRAFT],
  ])('按钮消失后焦点在标题上 / %s 之后', async (name, from, after) => {
    const { update } = show(saved(from))
    perform.mockImplementation(async () => {
      update(saved(after))
      return { ok: true, data: after }
    })
    button(name).focus()
    click(name)
    await answer(name)

    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus()
  })

  it('身份暂时无法确认：点「重试」先再问一次', () => {
    const failure: AdminFailure = { kind: 'auth_unavailable' }
    show(saved(WAITING, { action: { kind: 'withdraw', failure, unsure: false, fields: FIELDS } }))
    click('重试')

    expect(dialog()).toHaveTextContent('撤回这次提交？')
  })
})

describe('提交与撤回之后写明结果', () => {
  const SUBMITTED = '已提交，站长通过后才会公开。'
  const WITHDRAWN = '已撤回，现在可以修改。'
  const APPROVED_FIRST = '撤回之前站长已经通过，读者现在能看到。'
  const RETURNED_NOW = '站长已经退回，原因在页面上方。'
  const ELSEWHERE = '内容已在别处改过，请确认后再操作。'
  const SAID = [
    SUBMITTED,
    WITHDRAWN,
    APPROVED_FIRST,
    '站长已经通过，读者现在能看到。',
    RETURNED_NOW,
  ]

  /** Exactly this sentence about the outcome, in the place screen readers listen to. */
  function expectSaid(text: string | null) {
    expect(SAID.filter((each) => screen.queryByText(each))).toEqual(text === null ? [] : [text])
    if (text) expect(screen.getByText(text).closest('[aria-live="polite"]')).not.toBeNull()
  }

  it('提交新文章 / 在等待审核：写已提交；改动后消失', async () => {
    const { update } = await agree('提交审核', saved(DRAFT), saved(WAITING), true)
    expectSaid(SUBMITTED)

    update(saved(DRAFT, { fields: { ...FIELDS, title: '改过' }, dirty: true }))
    expectSaid(null)
  })

  it('提交审核 / 接口说成功，但文章已被退回：不说已提交', async () => {
    await agree('提交审核', saved(DRAFT), saved(BACK), true)

    expectSaid(RETURNED_NOW)
  })

  it('提交审核 / 接口说成功，但文章已经通过：写已通过，给文章链接', async () => {
    await agree('提交审核', saved(DRAFT), saved(APPROVED), true)

    expectSaid('站长已经通过，读者现在能看到。')
    expect(screen.getByRole('link', { name: '查看文章' })).toHaveAttribute(
      'href',
      '/posts/my-post/',
    )
  })

  it('提交审核 / 没成功，文章却因别处的提交在等待审核：不说已提交', async () => {
    await agree('提交审核', saved(DRAFT), saved(WAITING, { refreshed: true }), false)

    expectSaid(null)
    expect(screen.getByText(ELSEWHERE)).toBeInTheDocument()
  })

  it('提交审核 / 没存上：不说已提交', async () => {
    const failure: AdminFailure = { kind: 'under_review' }
    const after = saved(WAITING, { dirty: true, phase: 'failed', failure })
    await agree('提交审核', saved(DRAFT, { dirty: true }), after, false)

    expectSaid(null)
  })

  it('撤回后修改 / 写已撤回；没保存的字还在时也一样', async () => {
    await agree('撤回', saved(WAITING, { dirty: true }), saved(DRAFT, { dirty: true }), true)

    expectSaid(WITHDRAWN)
  })

  it.each([
    ['新文章', saved(WAITING), saved(APPROVED, { refreshed: true }), false],
    [
      '新文章，旁边还有撤回失败的原因',
      saved(WAITING),
      saved(APPROVED, {
        refreshed: true,
        action: {
          kind: 'withdraw',
          failure: { kind: 'not_under_review' },
          unsure: false,
          fields: FIELDS,
        },
      }),
      false,
    ],
    [
      '已发布文章的修改',
      saved(CHANGED_WAITING),
      saved({ ...PUBLISHED, version: 2 }, { refreshed: true }),
      false,
    ],
  ] as const)(
    '通过与撤回同时到达 / 站长先通过（%s）：单独一句话，不说已撤回或别处改过',
    async (_, from, after, ok) => {
      await agree('撤回', from, after, ok)

      expectSaid(APPROVED_FIRST)
      expect(screen.queryByText(ELSEWHERE)).toBeNull()
      expect(screen.queryByText(/撤回失败/)).toBeNull()
      expect(screen.getByRole('link', { name: '查看文章' })).toBeInTheDocument()
    },
  )

  it('通过与撤回同时到达 / 站长先通过，页面上还有没保存的字：也说，冲突照常请作者选', async () => {
    const after = saved(APPROVED, {
      dirty: true,
      conflict: { theirs: APPROVED },
      action: { kind: 'withdraw', failure: CONFLICT, unsure: false, fields: FIELDS },
    })
    await agree('撤回', saved(WAITING, { dirty: true }), after, false)

    expectSaid(APPROVED_FIRST)
    expect(screen.getByText(/撤回失败：内容已在别处改过/)).toBeInTheDocument()
  })

  it('通过与撤回同时到达 / 站长先退回：不说已撤回，接口说成功也一样', async () => {
    await agree('撤回', saved(WAITING), saved(BACK), true)

    expectSaid(RETURNED_NOW)
  })

  it('撤回 / 别处撤回、改过、再提交又被退回：写明内容已在别处改过', async () => {
    const elsewhere = post({ version: 2, title: '别处写的', review: RETURNED })
    await agree('撤回', saved(WAITING), saved(elsewhere, { refreshed: true }), false)

    expectSaid(null)
    expect(screen.getByText(ELSEWHERE)).toBeInTheDocument()
  })

  it('撤回 / 别处撤回后又放弃了修改：不说成已通过', async () => {
    const elsewhere = { ...PUBLISHED, version: 2, title: '线上的' }
    const after = saved(elsewhere, { refreshed: true })
    await agree('撤回', saved(CHANGED_WAITING), after, false)

    expectSaid(null)
    expect(screen.getByText(ELSEWHERE)).toBeInTheDocument()
  })

  it('撤回没确认成功：先不说，联网后按文章的状态写', async () => {
    const failure: AdminFailure = { kind: 'network' }
    const unsure = { kind: 'withdraw', failure, unsure: true, fields: FIELDS } as const
    const after = saved(WAITING, { unconfirmed: true, action: unsure })
    const { update } = await agree('撤回', saved(WAITING), after, false)
    expectSaid(null)
    expect(screen.getByRole('alert')).toHaveTextContent('没确认成功，请重试')

    update(saved(APPROVED, { refreshed: true }))
    expectSaid(APPROVED_FIRST)
  })

  it('提交之后别处又退回：不再写已提交', async () => {
    const { update } = await agree('提交审核', saved(DRAFT), saved(WAITING), true)

    update(saved(BACK))

    expectSaid(null)
  })
})

describe('手机上的操作条：其他作者', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }))
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    )
  })
  afterEach(() => vi.unstubAllGlobals())

  const dock = () => document.querySelector<HTMLElement>('[data-dock]')!

  it.each([
    ['草稿', DRAFT, ['删除草稿', '保存草稿', '提交审核'], 2],
    ['等待审核的新文章', WAITING, ['撤回'], 1],
    ['已发布文章的修改在等待审核', CHANGED_WAITING, ['下线', '撤回'], 1],
  ])('手机上的操作条 / %s', (_, from, expected, docked) => {
    show(saved(from))

    expect(names()).toEqual(expected)
    expect(within(dock()).getAllByRole('button')).toHaveLength(docked)
  })

  it.each([
    ['submit', DRAFT, '提交审核失败'],
    ['withdraw', WAITING, '撤回失败'],
  ] as const)('手机上的操作条 / %s 没做成：原因在操作条里', (kind, from, text) => {
    const failure: AdminFailure = { kind: 'server', status: 500 }
    show(saved(from, { action: { kind, failure, unsure: false, fields: FIELDS } }))

    expect(within(dock()).getByRole('alert')).toHaveTextContent(text)
  })
})

describe('写作页面的英文界面：提交审核', () => {
  it.each([
    ['草稿', DRAFT, ['Submit for review', 'Save draft', 'Delete draft'], 'Submit for review'],
    ['等待审核', CHANGED_WAITING, ['Withdraw', 'Unpublish'], 'Withdraw'],
  ])('写作页面的英文界面 / %s：按钮与确认框', (_, from, expected, name) => {
    show(saved(from), 'en')
    expect(names()).toEqual(expected)
    click(name)

    expect(document.body.textContent!.replace('编辑文章', '')).not.toMatch(/[\u4e00-\u9fff]/)
  })
})
