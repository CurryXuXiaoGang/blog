import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdminFailure } from '@/lib/admin-api'
import type { AdminPost } from '@/lib/api-client'
import Actions from './Actions'
import { renderIn } from './testLang'
import { useHeading } from './useHeading'
import { BLANK, type SaveController, type SaveState } from './saveController'

const flush = vi.fn<SaveController['flush']>()
const perform = vi.fn<SaveController['act']>()
const remove = vi.fn<SaveController['remove']>()
const onDeleted = vi.fn()
const controller = { flush, act: perform, remove } as unknown as SaveController

const FIELDS = {
  title: '示例',
  summary: '一句话',
  slug: 'my-post',
  bodyMarkdown: '正文',
  tags: [],
  language: 'zh' as const,
}

function post(over: Partial<AdminPost> = {}): AdminPost {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    ...FIELDS,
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
    ...over,
  }
}

const ONLINE = { publicSlug: 'my-post', publishedAt: '2026-12-20T00:00:00Z' }
const DRAFT = post()
const PUBLISHED = post({ ...ONLINE, status: 'published' })
const CHANGED = { ...PUBLISHED, hasUnpublishedChanges: true }
const OFFLINE = post({ ...ONLINE, status: 'unpublished' })

const saved = (from: AdminPost | null): SaveState => ({
  phase: from ? 'saved' : 'unsaved',
  dirty: false,
  post: from,
  fields: from ? FIELDS : BLANK,
  baseVersion: from?.version ?? null,
  unconfirmed: false,
  deleting: false,
  gone: false,
})

function show(state: SaveState, blocked = false) {
  const ui = (now: SaveState) => (
    <Actions
      controller={controller}
      state={now}
      blocked={blocked}
      backupFailed={false}
      onDeleted={onDeleted}
      heading={{ focus() {}, rescue() {} }}
      authUrl="https://curryxu.com"
    />
  )
  const view = render(ui(state))
  return { update: (now: SaveState) => view.rerender(ui(now)) }
}

const names = () => screen.getAllByRole('button').map((button) => button.textContent)
const button = (name: string) => screen.getByRole('button', { name })
const click = (name: string) => fireEvent.click(button(name))
const dialog = () => screen.getByRole('dialog')
const answer = async (name: string) => {
  fireEvent.click(within(dialog()).getByRole('button', { name }))
  await act(async () => {})
}

beforeEach(() => {
  vi.resetAllMocks()
  perform.mockResolvedValue({ ok: true, data: PUBLISHED })
})

describe('按文章状态提供操作', () => {
  it.each([
    ['新文章', null, ['发布', '保存草稿']],
    ['草稿', DRAFT, ['发布', '保存草稿', '删除草稿']],
    ['已发布', CHANGED, ['更新', '保存修改', '放弃修改', '下线']],
    ['已下线', OFFLINE, ['发布', '保存修改', '放弃修改']],
  ])('按文章状态提供操作 / %s', (_, from, expected) => {
    show(saved(from))

    expect(names()).toEqual(expected)
  })

  it.each([
    ['已发布', PUBLISHED, ['更新', '放弃修改']],
    ['已下线', OFFLINE, ['放弃修改']],
  ])('没有修改时 / %s：不可用并说明原因', (_, from, expected) => {
    show(saved(from))

    for (const name of expected) {
      expect(button(name)).toBeDisabled()
      expect(button(name)).toHaveAccessibleDescription('没有未更新的修改')
    }
    expect(screen.getAllByRole('button').filter((each) => each.matches(':disabled'))).toHaveLength(
      expected.length,
    )
  })

  it.each([
    ['服务器上有未发布的修改', CHANGED, false],
    ['本机有没存的修改', PUBLISHED, true],
  ])('按文章状态提供操作 / %s：可用，不写原因', (_, from, dirty) => {
    show({ ...saved(from), dirty })

    expect(button('更新')).toBeEnabled()
    expect(button('放弃修改')).toBeEnabled()
    expect(screen.queryByText('没有未更新的修改')).toBeNull()
  })

  it('按文章状态提供操作 / 还没选恢复或丢弃时都不可用', () => {
    show(saved(CHANGED), true)

    for (const each of screen.getAllByRole('button')) expect(each).toBeDisabled()
  })
})

describe('两处修改的冲突处理', () => {
  const CONFLICT: AdminFailure = {
    kind: 'conflict',
    version: 2,
    savedAt: '2026-12-27T14:00:00Z',
    status: 'draft',
  }
  const REASON = '内容已在别处改过。请选“用本机内容覆盖”或“改用别处的版本”。'

  it.each([
    ['草稿', DRAFT, ['发布', '保存草稿', '删除草稿']],
    ['已发布', CHANGED, ['更新', '保存修改', '放弃修改', '下线']],
    ['已下线', OFFLINE, ['发布', '保存修改', '放弃修改']],
  ])('两处修改的冲突处理 / 还没选时都不可用，原因是旁边的红字：%s', (_, from, expected) => {
    const state = { ...saved(from), dirty: true, conflict: { theirs: from } }
    const { update } = show({ ...state, phase: 'failed', failure: CONFLICT })
    expect(names()).toEqual(expected)
    for (const each of screen.getAllByRole('button')) {
      expect(each).toBeDisabled()
      expect(each).toHaveAccessibleDescription(`保存失败：${REASON}`)
    }

    // Found by an action, not by a save.
    update({
      ...state,
      action: { kind: 'publish', failure: CONFLICT, unsure: false, fields: FIELDS },
    })
    for (const each of screen.getAllByRole('button')) {
      expect(each).toBeDisabled()
      expect(each).toHaveAccessibleDescription(`${expected[0]}失败：${REASON}`)
    }
    update(saved(CHANGED))
    for (const each of screen.getAllByRole('button')) {
      expect(each).toBeEnabled()
      expect(each).not.toHaveAccessibleDescription()
    }
  })
})

describe('两处修改的冲突处理：由放弃修改发现', () => {
  it.each<AdminFailure>([
    { kind: 'network' },
    { kind: 'validation', errors: [{ field: 'slug', code: 'invalid_format', message: '不对' }] },
  ])('两处修改的冲突处理 / 先前有保存失败（$kind）：按钮的原因是冲突', (failure) => {
    const conflict: AdminFailure = {
      kind: 'conflict',
      version: 2,
      savedAt: '2026-12-27T14:00:00Z',
      status: 'published',
    }
    show({
      ...saved(CHANGED),
      phase: 'failed',
      dirty: true,
      failure,
      conflict: { theirs: CHANGED },
      action: { kind: 'discard', failure: conflict, unsure: false, fields: FIELDS },
    })

    for (const each of screen.getAllByRole('button')) {
      expect(each).toBeDisabled()
      expect(each).toHaveAccessibleDescription(
        '放弃修改失败：内容已在别处改过。请选“用本机内容覆盖”或“改用别处的版本”。',
      )
    }
  })
})

describe('保存状态与错误提示：空白文章', () => {
  it('保存状态与错误提示 / 空白文章点「保存草稿」：提示先写内容，写了就不再提示', () => {
    const { update } = show(saved(null))
    click('保存草稿')

    expect(screen.getByRole('alert')).toHaveTextContent(/^先写点内容再保存$/)
    expect(flush).not.toHaveBeenCalled()
    click('发布')
    expect(screen.getByRole('alert')).toHaveTextContent(/^先写点内容再发布$/)

    update({ ...saved(null), dirty: true, fields: FIELDS })
    expect(screen.queryByRole('alert')).toBeNull()
    click('保存草稿')
    expect(flush).toHaveBeenCalledTimes(1)
  })

  it('保存状态与错误提示 / 新建没收到回音后清空：照常保存，查明没建成才提示', () => {
    // Not known to be created, so what the server may hold still has to be emptied.
    const { update } = show({ ...saved(null), dirty: true })
    click('保存草稿')

    expect(flush).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('alert')).toBeNull()

    update(saved(null))
    expect(screen.getByRole('alert')).toHaveTextContent(/^先写点内容再保存$/)
  })

  it('保存状态与错误提示 / 已建过的文章清空后照常保存', () => {
    show({ ...saved(DRAFT), dirty: true, fields: BLANK })
    click('保存草稿')

    expect(flush).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('发布与更新的确认', () => {
  it('发布与更新的确认 / 新文章四项全空：不问也不调接口，提示先写内容', () => {
    const { update } = show(saved(null))
    click('发布')

    expect(screen.getByRole('alert')).toHaveTextContent('先写点内容再发布')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(perform).not.toHaveBeenCalled()
    expect(flush).not.toHaveBeenCalled()

    update({ ...saved(null), dirty: true, fields: FIELDS })
    expect(screen.queryByRole('alert')).toBeNull()
    click('发布')
    expect(dialog()).toBeInTheDocument()
  })

  it.each([
    ['发布', 'publish', DRAFT, '发布这篇文章？', '先不发布'],
    ['更新', 'publish', CHANGED, '更新给读者看？', '先不更新'],
    ['下线', 'unpublish', PUBLISHED, '下线这篇文章？', '先不下线'],
    ['放弃修改', 'discard', CHANGED, '放弃修改？', '先不放弃'],
  ] as const)(
    '发布与更新的确认、下线与放弃修改的确认 / %s：确认后才做，取消不发请求',
    async (name, kind, from, title, cancel) => {
      const seen = saved(from)
      const { update } = show(seen)
      click(name)
      expect(screen.getByRole('dialog', { name: title })).toBeInTheDocument()
      await answer(cancel)
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(perform).not.toHaveBeenCalled()

      click(name)
      // Read in the background while the question is open.
      update({ ...seen, fields: { ...FIELDS, title: '别处写的' } })
      await answer(name)

      expect(perform.mock.calls).toEqual([[kind, seen]])
      expect(flush).not.toHaveBeenCalled()
      expect(screen.queryByRole('dialog')).toBeNull()
    },
  )

  it('发布与更新的确认 / 请求中确认框留着且按钮不可用，结束才关', async () => {
    let finish!: (result: { ok: true; data: AdminPost }) => void
    perform.mockReturnValue(new Promise((resolve) => (finish = resolve)))
    const { update } = show(saved(DRAFT))
    click('发布')
    await answer('发布')
    for (const each of within(dialog()).getAllByRole('button')) expect(each).toBeDisabled()

    // The answer changes the post before the action is over; the question stays as asked.
    update(saved(PUBLISHED))
    expect(dialog()).toHaveTextContent('发布这篇文章？')
    await act(async () => finish({ ok: true, data: PUBLISHED }))

    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('发布成功后告诉作者', () => {
  it.each([
    ['published', '已发布，读者现在能看到。'],
    ['updated', '已更新，读者现在看到的是新内容。'],
  ] as const)('首次发布、更新并改地址 / %s：写明结果，文章在新标签页打开', (shown, text) => {
    const { update } = show(saved(DRAFT))
    // There before it says something, so that screen readers notice.
    const regions = [...document.querySelectorAll('[aria-live="polite"]')]
    update({ ...saved(PUBLISHED), shown })

    const link = screen.getByRole('link', { name: '查看文章' })
    expect(link).toHaveAttribute('href', '/posts/my-post/')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener')
    expect(regions).toContain(screen.getByText(text).closest('[aria-live="polite"]'))
    expect(regions).toContain(link.closest('[aria-live="polite"]'))

    update({ ...saved(PUBLISHED), dirty: true })
    expect(screen.queryByText(text)).toBeNull()
    expect(screen.queryByRole('link')).toBeNull()
  })
})

describe('保存状态与错误提示', () => {
  const failing = (
    kind: 'publish' | 'unpublish' | 'discard' | 'remove',
    failure: AdminFailure,
    unsure = false,
    from: AdminPost = DRAFT,
  ): SaveState => ({
    ...saved(from),
    unconfirmed: unsure,
    action: { kind, failure, unsure, fields: FIELDS },
  })

  it('字段不合格时发布 / 列出原因；改过的那一项不再列', () => {
    const state = failing('publish', {
      kind: 'validation',
      errors: [
        { field: 'summary', code: 'required', message: '发布前必须填写' },
        {
          field: 'slug',
          code: 'invalid_format',
          message: '只能用小写字母、数字和连字符，最多 100 个字符',
        },
      ],
    })
    const { update } = show(state)
    expect(screen.getByRole('alert')).toHaveTextContent(
      '发布失败：有内容不符合要求，改好后再点“发布”。',
    )
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      '摘要：发布前必须填写',
      '地址：只能用小写字母、数字和连字符，最多 100 个字符',
    ])

    update({ ...state, fields: { ...FIELDS, summary: '写了' } })
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      '地址：只能用小写字母、数字和连字符，最多 100 个字符',
    ])
    update({ ...state, fields: { ...FIELDS, summary: '写了', slug: 'ok' } })
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it.each([
    ['network', { kind: 'network' }],
    ['500', { kind: 'server', status: 500 }],
  ] as const)('读不到最新状态 / %s：没确认成功，请重试', (_, failure) => {
    show(failing('unpublish', failure, true, PUBLISHED))

    expect(screen.getByRole('alert')).toHaveTextContent(/^没确认成功，请重试。$/)
  })

  it('读不到最新状态 / 读取时需要登录：两件事都说', () => {
    show(failing('unpublish', { kind: 'login_required' }, true, PUBLISHED))

    expect(screen.getByText('没确认成功，请重试。')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '去登录' })).toBeInTheDocument()
  })

  it('发布、下线与放弃的响应丢失_没确认成功后再点须再确认', async () => {
    show(failing('publish', { kind: 'network' }, true))
    click('发布')

    expect(dialog()).toHaveTextContent('发布这篇文章？')
    expect(perform).not.toHaveBeenCalled()
    await answer('发布')
    expect(perform).toHaveBeenCalledTimes(1)
  })

  it('保存状态与错误提示 / 身份暂时无法确认：点「重试」先再问一次', async () => {
    show(failing('unpublish', { kind: 'auth_unavailable' }, false, PUBLISHED))
    click('重试')

    expect(dialog()).toHaveTextContent('下线这篇文章？')
    expect(perform).not.toHaveBeenCalled()
  })

  it('保存状态与错误提示 / 其他失败：说明哪个操作失败与下一步', () => {
    show(failing('publish', { kind: 'server', status: 403 }, false, CHANGED))

    expect(screen.getByRole('alert')).toHaveTextContent(
      '更新失败：服务器出了问题。内容还在，请稍后点“更新”。',
    )
  })
})

describe('删除草稿的入口与确认', () => {
  it('取消 / 写明标题与找不回来，不发请求', async () => {
    show(saved(DRAFT))
    click('删除草稿')
    expect(screen.getByRole('dialog', { name: '删除这篇草稿？' })).toHaveTextContent(
      '“示例”删掉后找不回来。',
    )
    await answer('先不删')

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(remove).not.toHaveBeenCalled()
  })

  it('确认删除 / 成功后离开，确认框不关', async () => {
    remove.mockResolvedValue({ ok: true, data: undefined })
    const seen = saved(DRAFT)
    const { update } = show(seen)
    click('删除草稿')
    update({ ...seen, fields: { ...FIELDS, title: '别处写的' } })
    await answer('删除草稿')

    expect(remove.mock.calls).toEqual([[seen]])
    expect(perform).not.toHaveBeenCalled()
    expect(onDeleted).toHaveBeenCalledTimes(1)
    // The page is on its way out: nothing can be typed that would be lost.
    expect(dialog()).toBeInTheDocument()
  })

  it('删除草稿的结果处理 / 失败时关上确认框，不离开', async () => {
    remove.mockResolvedValue({ ok: false, failure: { kind: 'network' } })
    show(saved(DRAFT))
    click('删除草稿')
    await answer('删除草稿')

    expect(onDeleted).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it.each<[string, AdminFailure, boolean, string]>([
    ['删除请求网络失败', { kind: 'network' }, true, '没确认删掉，请重试。'],
    ['已在别处发布', { kind: 'not_draft' }, false, '已经发布过，不能删除，只能下线。'],
  ])('删除草稿的结果处理 / %s：在按钮旁说明', (_, failure, unsure, text) => {
    const state: SaveState = {
      ...saved(DRAFT),
      action: { kind: 'remove', failure, unsure, fields: FIELDS },
    }
    const { update } = show(state)
    const notice = screen.getByRole('alert')
    expect(notice).toHaveTextContent(text)
    expect(notice.nextElementSibling).toBe(button('删除草稿'))

    update({ ...state, post: PUBLISHED })
    expect(screen.getByRole('alert')).toHaveTextContent(text)
    expect(screen.queryByRole('button', { name: '删除草稿' })).toBeNull()
  })

  it('正在编辑的草稿已被删除 / 其他操作都不可用', () => {
    show({ ...saved(DRAFT), gone: true, dirty: true, failure: { kind: 'not_found' } })

    for (const each of screen.getAllByRole('button')) expect(each).toBeDisabled()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('手机上的操作条', () => {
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

  /** The one bar, with both main buttons in it. */
  const dock = () => {
    const docks = document.querySelectorAll<HTMLElement>('[data-dock]')
    expect(docks).toHaveLength(1)
    expect(within(docks[0]!).getAllByRole('button').slice(-2)).toEqual([
      screen.getByRole('button', { name: /^保存/ }),
      button('发布'),
    ])
    return docks[0]!
  }
  const offline: AdminFailure = { kind: 'network' }

  it('手机上的操作条 / 操作条里先保存后发布，其余按钮在它前面，键盘顺序与看到的一致', () => {
    show(saved(CHANGED))
    expect(names()).toEqual(['放弃修改', '下线', '保存修改', '更新'])
  })

  it('手机上的操作条 / 键盘盖住页面时操作条在键盘上方', () => {
    vi.stubGlobal('innerHeight', 800)
    vi.stubGlobal('visualViewport', Object.assign(new EventTarget(), { height: 500, offsetTop: 0 }))
    show(saved(DRAFT))

    expect(dock()).toHaveStyle({ bottom: '300px' })
  })

  it('手机上的操作条 / 保存状态在按钮上方；保存失败时只写原因，不重复', () => {
    const { update } = show(saved(DRAFT))
    expect(within(dock()).getByRole('status')).toHaveTextContent('已保存')

    update({ ...saved(DRAFT), phase: 'failed', dirty: true, failure: offline })
    expect(within(dock()).getByRole('alert')).toHaveTextContent('保存失败：网络断开了')
    expect(within(dock()).getByRole('status')).toBeEmptyDOMElement()
  })

  it.each<['publish' | 'discard' | 'remove', AdminPost, string, boolean]>([
    ['publish', DRAFT, '发布失败', true],
    ['discard', { ...OFFLINE, hasUnpublishedChanges: true }, '放弃修改失败', false],
    ['remove', DRAFT, '删除草稿失败', false],
  ])('保存状态与错误提示 / %s 没做成：原因写在点过的按钮旁边', (kind, from, text, inDock) => {
    show({
      ...saved(from),
      action: { kind, failure: { kind: 'server', status: 403 }, unsure: false, fields: FIELDS },
    })

    const notice = screen.getByRole('alert')
    expect(notice).toHaveTextContent(text)
    expect(dock().contains(notice)).toBe(inDock)
  })

  it('没有修改时 / 两个不可用的按钮旁边都写原因', () => {
    show(saved(PUBLISHED))

    for (const name of ['更新', '放弃修改']) {
      expect(button(name)).toBeDisabled()
      expect(button(name)).toHaveAccessibleDescription('没有未更新的修改')
    }
    expect(screen.getAllByText('没有未更新的修改')).toHaveLength(2)
  })
})

describe('写作页面的手机与无障碍', () => {
  it('只用键盘发布 / 做完后按钮不可用时仍留住焦点，移开后才真正停用', async () => {
    const { update } = show(saved(CHANGED))
    act(() => button('更新').focus())
    click('更新')
    act(() => within(dialog()).getByRole('button', { name: '更新' }).focus())
    update(saved(PUBLISHED))
    await answer('更新')
    act(() => button('更新').focus())

    expect(button('更新')).toHaveFocus()
    expect(button('更新')).toHaveAttribute('aria-disabled', 'true')
    expect(button('更新')).toHaveAccessibleDescription('没有未更新的修改')
    click('更新')
    expect(screen.queryByRole('dialog')).toBeNull()

    act(() => button('保存修改').focus())
    expect(button('更新')).toBeDisabled()
  })
})

/** The buttons under a title of their own, as on the editing page. */
function WithTitle({ state }: { state: SaveState }) {
  const [ref, heading] = useHeading()
  return (
    <>
      <h1 ref={ref} tabIndex={-1}>
        编辑文章
      </h1>
      <textarea aria-label="正文" />
      <Actions
        controller={controller}
        state={state}
        blocked={false}
        backupFailed={false}
        onDeleted={onDeleted}
        heading={heading}
        authUrl="https://curryxu.com"
      />
    </>
  )
}

describe('保存冲突后焦点不丢', () => {
  const conflicted = { ...saved(DRAFT), dirty: true, conflict: { theirs: DRAFT } }
  const title = () => screen.getByRole('heading', { level: 1 })

  function save() {
    const view = render(<WithTitle state={{ ...saved(DRAFT), dirty: true }} />)
    button('保存草稿').focus()
    fireEvent.click(button('保存草稿'))
    return view
  }

  it('键盘保存遇到冲突：焦点到页面标题，页面不滚动', () => {
    const view = save()
    const spy = vi.spyOn(title(), 'focus')

    view.rerender(<WithTitle state={conflicted} />)

    expect(title()).toHaveFocus()
    expect(spy).toHaveBeenCalledWith({ preventScroll: true })
  })

  it('返回前已点进正文：焦点不动', () => {
    const view = save()
    screen.getByRole('textbox', { name: '正文' }).focus()

    view.rerender(<WithTitle state={conflicted} />)

    expect(screen.getByRole('textbox', { name: '正文' })).toHaveFocus()
  })
})

describe('写作页面的英文界面', () => {
  function inEnglish(state: SaveState, backupFailed = false) {
    renderIn(
      'en',
      <Actions
        controller={controller}
        state={state}
        blocked={false}
        backupFailed={backupFailed}
        onDeleted={onDeleted}
        heading={{ focus() {}, rescue() {} }}
        authUrl="https://curryxu.com"
      />,
    )
  }

  it.each([
    [DRAFT, ['Publish', 'Save draft', 'Delete draft']],
    [PUBLISHED, ['Update', 'Save changes', 'Discard changes', 'Unpublish']],
    [OFFLINE, ['Publish', 'Save changes', 'Discard changes']],
  ])('写作页面的英文界面 / 按状态的按钮 %#', (from, labels) => {
    inEnglish(saved(from))

    for (const label of labels) expect(button(label)).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/[\u4e00-\u9fff]/)
  })

  it('写作页面的英文界面 / 提示、没有修改与本机备份', () => {
    inEnglish(saved(PUBLISHED), true)

    expect(
      screen.getByText('Autosave and “Save changes” don’t change what readers see'),
    ).toBeInTheDocument()
    expect(screen.getByText('No changes to update')).toBeInTheDocument()
    expect(screen.getByText('Can’t back up on this device')).toBeInTheDocument()
  })

  it('写作页面的英文界面 / 空白时点保存与发布', () => {
    inEnglish(saved(null))
    expect(
      screen.getByText('Saves automatically a few seconds after you stop typing'),
    ).toBeInTheDocument()

    click('Save draft')
    expect(screen.getByRole('alert')).toHaveTextContent('Write something before saving')
    click('Publish')
    expect(screen.getByRole('alert')).toHaveTextContent('Write something before publishing')
  })

  it.each([
    ['published', 'Published. Readers can see it now.'],
    ['updated', 'Updated. Readers now see the new version.'],
  ] as const)('写作页面的英文界面 / %s 之后', (shown, text) => {
    inEnglish({ ...saved(PUBLISHED), shown, refreshed: true })

    expect(screen.getByText(text)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'View post' })).toBeInTheDocument()
    expect(
      screen.getByText('This post was changed elsewhere. Check it, then try again.'),
    ).toBeInTheDocument()
  })

  it.each([
    ['publish', DRAFT, 'Couldn’t publish: ', 'Publish'],
    ['publish', PUBLISHED, 'Couldn’t update: ', 'Update'],
    ['unpublish', PUBLISHED, 'Couldn’t unpublish: ', 'Unpublish'],
    ['discard', CHANGED, 'Couldn’t discard the changes: ', 'Discard changes'],
    ['remove', DRAFT, 'Couldn’t delete the draft: ', 'Delete draft'],
  ] as const)('写作页面的英文界面 / %s 失败 %#', (kind, from, start, label) => {
    inEnglish({
      ...saved(from),
      action: { kind, failure: { kind: 'network' }, unsure: false, fields: FIELDS },
    })

    expect(screen.getByRole('alert').textContent).toBe(
      `${start}You’re offline. Your text is still here; select “${label}” once you’re back online.`,
    )
  })

  it.each([
    ['remove', 'Couldn’t confirm it was deleted. Please try again.'],
    ['publish', 'Couldn’t confirm it worked. Please try again.'],
  ] as const)('写作页面的英文界面 / %s 没确认', (kind, text) => {
    inEnglish({
      ...saved(DRAFT),
      action: { kind, failure: { kind: 'network' }, unsure: true, fields: FIELDS },
    })

    expect(screen.getByRole('alert')).toHaveTextContent(text)
  })
})

describe('切换语言不影响稿子：确认框', () => {
  const element = (state: SaveState) => (
    <Actions
      controller={controller}
      state={state}
      blocked={false}
      backupFailed={false}
      onDeleted={onDeleted}
      heading={{ focus() {}, rescue() {} }}
      authUrl="https://curryxu.com"
    />
  )

  it('切换语言不影响稿子 / 确认框开着时账号答复到达：框仍开着，发布打开时的那份内容', async () => {
    const opened = saved(DRAFT)
    const view = renderIn('zh', element(opened))
    click('发布')
    const box = dialog()
    // The post has moved on behind the dialog.
    view.rerender(element({ ...opened, fields: { ...FIELDS, slug: 'later' } }))

    view.switchTo('en')

    expect(dialog()).toBe(box)
    expect(box).toHaveAccessibleName('Publish this post?')
    expect(box).toHaveTextContent('/posts/my-post/')
    expect(perform).not.toHaveBeenCalled()
    await answer('Publish')
    expect(perform.mock.calls).toEqual([['publish', opened]])
  })

  it('作者写的内容不翻译 / 确认框里的标题原样显示并标 zh-CN', () => {
    const state = saved(DRAFT)
    const view = renderIn('zh', element({ ...state, fields: { ...FIELDS, title: ' {slug}$& ' } }))
    click('删除草稿')

    view.switchTo('en')

    expect(dialog()).toHaveTextContent('“{slug}$&” can’t be recovered after it’s deleted.')
    expect(within(dialog()).getByText('{slug}$&')).toHaveAttribute('lang', 'zh-CN')
  })

  it('作者写的内容不翻译 / 没有标题：确认框里的 Untitled 不标 zh-CN', () => {
    const state = saved(DRAFT)
    renderIn('en', element({ ...state, fields: { ...FIELDS, title: ' ' } }))
    click('Delete draft')

    expect(dialog()).toHaveTextContent('“Untitled” can’t be recovered')
    expect(dialog().querySelector('[lang]')).toBeNull()
  })
})

describe('选择文章语言', () => {
  it.each([
    ['保存草稿', '先写点内容再保存'],
    ['发布', '先写点内容再发布'],
  ])('空白新文章只改语言 / 点「%s」：仍算没写内容', (name, text) => {
    show({ ...saved(null), fields: { ...BLANK, language: 'en' } })
    click(name)

    expect(screen.getByRole('alert')).toHaveTextContent(text)
    expect(flush).not.toHaveBeenCalled()
  })
})

describe('作者写的内容不翻译：确认框按所选语言', () => {
  it('作者写的内容不翻译 / 确认框里的标题按文章语言标 en', () => {
    const state = saved(DRAFT)
    show({ ...state, fields: { ...FIELDS, title: 'Sample', language: 'en' } })
    click('删除草稿')

    expect(within(dialog()).getByText('Sample')).toHaveAttribute('lang', 'en')
  })
})

describe('每日发布上限', () => {
  const USED_UP: AdminFailure = { kind: 'daily_publish_limit', limit: 5 }

  it.each([
    ['zh', '发布失败：今天已发布 5 篇，明天 00:00 后恢复'],
    [
      'en',
      'Couldn’t publish: You’ve reached today’s limit of 5 published posts. Publishing resumes after 00:00 tomorrow',
    ],
  ] as const)('每日发布上限 / 第六篇的说明（%s）', (lang, told) => {
    renderIn(
      lang,
      <Actions
        controller={controller}
        state={{
          ...saved(DRAFT),
          action: { kind: 'publish', failure: USED_UP, unsure: false, fields: FIELDS },
        }}
        blocked={false}
        backupFailed={false}
        onDeleted={onDeleted}
        heading={{ focus() {}, rescue() {} }}
        authUrl="https://curryxu.com"
      />,
    )

    expect(screen.getByRole('alert').textContent).toBe(told)
  })
})

describe('写请求的频率上限与每天新建草稿的上限：自动保存的说明', () => {
  const HINT = '停止打字几秒后会自动保存'
  const WAITS: AdminFailure[] = [
    { kind: 'too_fast', seconds: 40 },
    { kind: 'daily_draft_limit', limit: 50, seconds: 3600 },
  ]
  const failedWith = (failure: AdminFailure): SaveState => ({ ...saved(DRAFT), failure })
  const notPublished = (failure: AdminFailure): SaveState => ({
    ...saved(DRAFT),
    action: { kind: 'publish', failure, unsure: false, fields: FIELDS },
  })

  it.each(WAITS)('写请求的频率上限 / 要等的时候不说停几秒就保存：$kind', (failure) => {
    const { update } = show(saved(DRAFT))
    expect(screen.getByText(HINT)).toBeInTheDocument()

    update(failedWith(failure))
    expect(screen.queryByText(HINT)).toBeNull()
    update(notPublished(failure))
    expect(screen.queryByText(HINT)).toBeNull()

    update(failedWith({ kind: 'network' }))
    expect(screen.getByText(HINT)).toBeInTheDocument()
  })
})
