import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdminApi, AdminFailure, PostFields } from '@/lib/admin-api'
import type { AdminPost } from '@/lib/api-client'
import { createSaveController, type SaveController } from './saveController'

const ID = '00000000-0000-4000-8000-000000000001'
const NEXT_ID = '00000000-0000-4000-8000-000000000002'
const BLANK: PostFields = { title: '', summary: '', slug: '', bodyMarkdown: '' }

const create = vi.fn<AdminApi['create']>()
const save = vi.fn<AdminApi['save']>()
const get = vi.fn<AdminApi['get']>()
const onIdChange = vi.fn()
const onChange = vi.fn()
let controller: SaveController

const written = (body: string): PostFields => ({ ...BLANK, bodyMarkdown: body })

function post(version: number, fields: PostFields): AdminPost {
  return {
    id: ID,
    ...fields,
    status: 'draft',
    version,
    hasUnpublishedChanges: false,
    publicSlug: null,
    publicUrl: null,
    readingMinutes: 1,
    createdAt: '2026-12-20T00:00:00Z',
    publishedAt: null,
    publicUpdatedAt: null,
    savedAt: '2026-12-27T13:30:00Z',
  }
}

const failed = (failure: AdminFailure) => ({ ok: false, failure }) as const
const created = (fields: PostFields) =>
  ({ ok: true, data: { ...post(1, fields), existing: false } }) as const
const existing = (version: number, fields: PostFields) =>
  ({ ok: true, data: { ...post(version, fields), existing: true } }) as const

const found = (version: number, fields: PostFields) =>
  ({ ok: true, data: post(version, fields) }) as const
const conflict = (version: number) =>
  failed({ kind: 'conflict', version, savedAt: '2026-12-27T13:30:00Z', status: 'draft' })

/** Unless a test says otherwise, the server still holds what the page was opened with. */
function start(from: AdminPost | null) {
  get.mockResolvedValue(from ? { ok: true, data: from } : failed({ kind: 'not_found' }))
  controller = createSaveController({
    api: { create, save, get },
    id: ID,
    post: from,
    newId: () => NEXT_ID,
    onIdChange,
    onChange,
  })
}

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)

/** An answer the test gives when it wants to. */
function later<T>() {
  let answer!: (value: T) => void
  const promise = new Promise<T>((resolve) => {
    answer = resolve
  })
  return { promise, answer }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.resetAllMocks()
  create.mockImplementation(async (_, fields) => created(fields))
  save.mockImplementation(async (_, version, fields) => ({
    ok: true,
    data: post(version + 1, fields),
  }))
})

afterEach(() => {
  controller.dispose()
  vi.useRealTimers()
})

describe('自动保存与手动保存', () => {
  it('自动保存_停止输入 3 秒后保存一次', async () => {
    start(post(4, written('旧')))
    controller.edit(written('新'))
    expect(controller.state).toMatchObject({ phase: 'unsaved', dirty: true })

    await pass(2999)
    expect(save).not.toHaveBeenCalled()
    await pass(1)

    expect(save.mock.calls).toEqual([[ID, 4, written('新')]])
    expect(controller.state).toMatchObject({ phase: 'saved', dirty: false, post: { version: 5 } })
    expect(onChange).toHaveBeenLastCalledWith(controller.state)
    await pass(60_000)
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('自动保存_连续输入时最迟 30 秒保存一次', async () => {
    start(post(1, written('')))
    for (let second = 0; second < 30; second += 1) {
      controller.edit(written('字'.repeat(second + 1)))
      await pass(1000)
    }

    expect(save).toHaveBeenCalledTimes(1)
  })

  it('自动保存_组字期间不保存', async () => {
    start(post(1, written('')))
    controller.edit(written('甲'))
    controller.setComposing(true)
    controller.edit(written('甲pin'))
    await pass(20_000)
    expect(await controller.flush()).toBe(false)
    expect(save).not.toHaveBeenCalled()

    controller.edit(written('甲拼'))
    controller.setComposing(false)
    await pass(3000)

    expect(save.mock.calls).toEqual([[ID, 1, written('甲拼')]])
  })

  it('自动保存_组字超过 30 秒则组字一结束就保存', async () => {
    start(post(1, written('')))
    controller.setComposing(true)
    controller.edit(written('pin'))
    await pass(31_000)
    expect(save).not.toHaveBeenCalled()

    controller.edit(written('拼'))
    controller.setComposing(false)
    await pass(0)

    expect(save.mock.calls).toEqual([[ID, 1, written('拼')]])
  })

  it('自动保存_排队时开始组字则等组字结束', async () => {
    start(post(1, written('')))
    const first = later<Awaited<ReturnType<AdminApi['save']>>>()
    save.mockReturnValueOnce(first.promise)
    controller.edit(written('一'))
    await pass(3000)
    controller.edit(written('一二'))
    await pass(3000)
    controller.setComposing(true)
    controller.edit(written('一二san'))

    first.answer({ ok: true, data: post(2, written('一')) })
    await pass(0)
    expect(save).toHaveBeenCalledTimes(1)
    controller.edit(written('一二三'))
    controller.setComposing(false)
    await pass(3000)

    expect(save.mock.calls[1]).toEqual([ID, 2, written('一二三')])
  })

  it('自动保存_返回不覆盖新输入且随后再存', async () => {
    start(post(1, written('')))
    const first = later<Awaited<ReturnType<AdminApi['save']>>>()
    save.mockReturnValueOnce(first.promise)
    controller.edit(written('前面'))
    await pass(3000)
    expect(controller.state.phase).toBe('saving')

    controller.edit(written('前面后续'))
    first.answer({ ok: true, data: post(2, written('前面')) })
    await pass(0)
    expect(controller.state).toMatchObject({
      phase: 'unsaved',
      dirty: true,
      fields: written('前面后续'),
    })
    await pass(3000)

    expect(save.mock.calls[1]).toEqual([ID, 2, written('前面后续')])
    expect(controller.state.phase).toBe('saved')
  })

  it('自动保存_保存途中改回原样也会再存', async () => {
    start(post(1, written('原样')))
    const first = later<Awaited<ReturnType<AdminApi['save']>>>()
    save.mockReturnValueOnce(first.promise)
    controller.edit(written('改过'))
    await pass(3000)
    controller.edit(written('原样'))
    first.answer({ ok: true, data: post(2, written('改过')) })
    await pass(3000)

    expect(save.mock.calls[1]).toEqual([ID, 2, written('原样')])
  })

  it('自动保存_保存途中改回原样仍算未保存，转入后台时排队再存', async () => {
    start(post(1, written('原样')))
    const first = later<Awaited<ReturnType<AdminApi['save']>>>()
    save.mockReturnValueOnce(first.promise)
    controller.edit(written('改过'))
    await pass(3000)
    expect(controller.state).toMatchObject({ phase: 'saving', dirty: true })

    controller.edit(written('原样'))
    expect(controller.state).toMatchObject({ phase: 'saving', dirty: true })
    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    hidden.mockRestore()
    first.answer({ ok: true, data: post(2, written('改过')) })
    await pass(0)

    expect(save.mock.calls[1]).toEqual([ID, 2, written('原样')])
    expect(controller.state).toMatchObject({ phase: 'saved', dirty: false })
  })

  it('手动保存_组字中点了保存，组字结束后仍按手动保存', async () => {
    start(post(1, written('')))
    save.mockResolvedValueOnce(failed({ kind: 'login_required' }))
    controller.edit(written('甲'))
    await pass(3000)
    controller.setComposing(true)
    controller.edit(written('甲yi'))
    expect(await controller.flush()).toBe(false)
    expect(save).toHaveBeenCalledTimes(1)

    controller.edit(written('甲乙'))
    controller.setComposing(false)
    await pass(0)

    expect(save).toHaveBeenLastCalledWith(ID, 1, written('甲乙'))
    expect(controller.state.phase).toBe('saved')
  })

  it('自动保存_保存很久才返回后，连续输入仍最迟 30 秒保存', async () => {
    start(post(1, written('')))
    const first = later<Awaited<ReturnType<AdminApi['save']>>>()
    save.mockReturnValueOnce(first.promise)
    controller.edit(written('甲'))
    await pass(3000)
    controller.edit(written('甲乙'))
    controller.edit(written('甲'))
    await pass(31_000)
    first.answer({ ok: true, data: post(2, written('甲')) })
    for (let second = 0; second < 30; second += 1) {
      controller.edit(written('字'.repeat(second + 1)))
      await pass(1000)
    }

    expect(save).toHaveBeenCalledTimes(2)
  })

  it('手动保存_立即保存，且之后不再自动存同样的内容', async () => {
    start(post(1, written('')))
    controller.edit(written('甲'))

    expect(await controller.flush()).toBe(true)
    await pass(60_000)

    expect(save).toHaveBeenCalledTimes(1)
  })

  it('手动保存_连点两次只发一次，失败也不连着重发', async () => {
    start(post(1, written('')))
    save.mockResolvedValue(failed({ kind: 'network' }))
    controller.edit(written('甲'))

    expect(await Promise.all([controller.flush(), controller.flush()])).toEqual([false, false])

    expect(save).toHaveBeenCalledTimes(1)
  })

  it('手动保存_没有改动时不发请求', async () => {
    start(post(1, written('甲')))

    expect(await controller.flush()).toBe(true)
    expect(save).not.toHaveBeenCalled()
  })

  it('自动保存_改回原样就不保存', async () => {
    start(post(1, written('甲')))
    controller.edit(written('甲乙'))
    controller.edit(written('甲'))
    expect(controller.state).toMatchObject({ phase: 'saved', dirty: false })
    await pass(60_000)

    expect(save).not.toHaveBeenCalled()
  })

  it('自动保存_页面转入后台时立即保存', async () => {
    start(post(1, written('')))
    controller.edit(written('甲'))
    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    hidden.mockRestore()
    await pass(0)

    expect(save).toHaveBeenCalledTimes(1)
  })

  it('自动保存_停用后不再保存', async () => {
    start(post(1, written('')))
    controller.edit(written('甲'))
    controller.dispose()
    onChange.mockClear()
    window.dispatchEvent(new Event('online'))
    await pass(60_000)

    expect(save).not.toHaveBeenCalled()
    expect(onChange).not.toHaveBeenCalled()
  })
})

describe('编辑页的新建与载入', () => {
  it('编辑页的新建与载入 / 什么都不填：不创建草稿', async () => {
    start(null)
    expect(controller.state).toMatchObject({ phase: 'unsaved', dirty: false, fields: BLANK })
    expect(await controller.flush()).toBe(false)
    controller.edit(written('甲'))
    controller.edit(BLANK)
    await pass(60_000)

    expect(create).not.toHaveBeenCalled()
  })

  it('编辑页的新建与载入 / 首次保存只创建一次，之后按版本号保存', async () => {
    start(null)
    const first = later<Awaited<ReturnType<AdminApi['create']>>>()
    create.mockReturnValueOnce(first.promise)
    controller.edit(written('甲'))
    await pass(3000)
    void controller.flush()
    controller.edit(written('甲乙'))
    void controller.flush()
    first.answer(created(written('甲')))
    await pass(3000)

    expect(create.mock.calls).toEqual([[ID, written('甲')]])
    expect(save.mock.calls).toEqual([[ID, 1, written('甲乙')]])
  })
})

describe('新建重试不产生重复草稿', () => {
  it('新建重试_网络失败后用同一编号', async () => {
    start(null)
    create.mockResolvedValueOnce(failed({ kind: 'network' }))
    controller.edit(written('甲'))
    await pass(3000)
    controller.edit(written('甲乙'))
    await pass(3000)

    expect(create.mock.calls).toEqual([
      [ID, written('甲')],
      [ID, written('甲乙')],
    ])
    expect(controller.state.phase).toBe('saved')
  })

  it('新建重试_200且内容相同则继续', async () => {
    start(null)
    create.mockResolvedValue(existing(3, written('甲')))
    controller.edit(written('甲'))

    expect(await controller.flush()).toBe(true)

    expect(save).not.toHaveBeenCalled()
    expect(controller.state).toMatchObject({ phase: 'saved', post: { version: 3 } })
  })

  it('新建重试_200内容不同且版本1则用版本1保存本机内容', async () => {
    start(null)
    create.mockResolvedValue(existing(1, written('甲')))
    controller.edit(written('甲乙'))

    expect(await controller.flush()).toBe(true)

    expect(save.mock.calls).toEqual([[ID, 1, written('甲乙')]])
    expect(controller.state).toMatchObject({ phase: 'saved', post: { version: 2 } })
  })

  it('新建重试_200版本大于1进冲突状态', async () => {
    start(null)
    create.mockResolvedValue(existing(2, written('别处写的')))
    controller.edit(written('甲'))

    expect(await controller.flush()).toBe(false)
    expect(controller.state).toMatchObject({
      phase: 'failed',
      dirty: true,
      fields: written('甲'),
      failure: { kind: 'conflict', version: 2 },
      conflict: { theirs: { version: 2, bodyMarkdown: '别处写的' } },
    })
    controller.edit(written('甲乙'))
    await pass(60_000)
    expect(await controller.flush()).toBe(false)

    expect(create).toHaveBeenCalledTimes(1)
    expect(save).not.toHaveBeenCalled()
  })

  it('新建重试_id_in_use换编号再建一次且回调onIdChange', async () => {
    start(null)
    create.mockResolvedValueOnce(failed({ kind: 'id_in_use' }))
    controller.edit(written('甲'))

    expect(await controller.flush()).toBe(true)

    expect(onIdChange.mock.calls).toEqual([[ID, NEXT_ID]])
    expect(create.mock.calls).toEqual([
      [ID, written('甲')],
      [NEXT_ID, written('甲')],
    ])
    controller.edit(written('甲乙'))
    await controller.flush()
    expect(save).toHaveBeenCalledWith(NEXT_ID, 1, written('甲乙'))
  })

  it('新建重试_换编号后仍被占用则停', async () => {
    start(null)
    create.mockResolvedValue(failed({ kind: 'id_in_use' }))
    controller.edit(written('甲'))
    await pass(3000)
    controller.edit(written('甲乙'))
    await pass(60_000)

    expect(create).toHaveBeenCalledTimes(2)
    expect(controller.state).toMatchObject({ phase: 'failed', failure: { kind: 'id_in_use' } })
  })
})

describe('保存状态与错误提示', () => {
  it.each<AdminFailure>([{ kind: 'network' }, { kind: 'auth_unavailable' }])(
    '保存状态与错误提示 / $kind：不自己重发，下一次改动或联网时重试',
    async (failure) => {
      start(post(1, written('')))
      save.mockResolvedValueOnce(failed(failure)).mockResolvedValueOnce(failed(failure))
      controller.edit(written('甲'))
      await pass(60_000)
      expect(save).toHaveBeenCalledTimes(1)
      expect(controller.state).toMatchObject({ phase: 'failed', dirty: true, failure })

      controller.edit(written('甲乙'))
      expect(controller.state.phase).toBe('failed')
      await pass(3000)
      expect(save).toHaveBeenCalledTimes(2)

      window.dispatchEvent(new Event('online'))
      await pass(0)
      expect(save).toHaveBeenLastCalledWith(ID, 1, written('甲乙'))
      expect(controller.state.phase).toBe('saved')
      expect(controller.state.failure).toBeUndefined()
    },
  )

  it.each<AdminFailure>([{ kind: 'network' }, { kind: 'auth_unavailable' }])(
    '保存状态与错误提示 / $kind：保存途中联过网，失败后再试一次，只一次',
    async (failure) => {
      start(post(1, written('')))
      const first = later<Awaited<ReturnType<AdminApi['save']>>>()
      save.mockReturnValueOnce(first.promise).mockResolvedValue(failed(failure))
      controller.edit(written('甲'))
      await pass(3000)
      window.dispatchEvent(new Event('online'))
      await pass(0)
      expect(save).toHaveBeenCalledTimes(1)

      first.answer(failed(failure))
      await pass(60_000)

      expect(save).toHaveBeenCalledTimes(2)
      expect(controller.state.phase).toBe('failed')
    },
  )

  it('保存状态与错误提示 / 保存途中改回原样、那次又不合格：不留下失败', async () => {
    start(post(1, written('原样')))
    const first = later<Awaited<ReturnType<AdminApi['save']>>>()
    save.mockReturnValueOnce(first.promise)
    controller.edit(written('改过'))
    await pass(3000)
    controller.edit(written('原样'))
    first.answer(failed({ kind: 'validation', errors: [] }))
    await pass(60_000)

    expect(save).toHaveBeenCalledTimes(1)
    expect(controller.state).toMatchObject({ phase: 'saved', dirty: false, failure: undefined })
  })

  it.each<AdminFailure>([
    { kind: 'conflict', version: 2, savedAt: '2026-12-27T13:30:00Z', status: 'draft' },
    { kind: 'login_required' },
    { kind: 'mfa_required' },
    { kind: 'not_author' },
    { kind: 'still_unauthenticated' },
    { kind: 'not_found' },
  ])('保存状态与错误提示 / $kind：不再自动保存，输入仍在', async (failure) => {
    start(post(1, written('')))
    get.mockResolvedValue(found(2, written('别处写的')))
    save.mockResolvedValue(failed(failure))
    controller.edit(written('甲'))
    await pass(3000)
    controller.edit(written(''))
    controller.edit(written('甲乙'))
    window.dispatchEvent(new Event('online'))
    await pass(60_000)

    expect(save).toHaveBeenCalledTimes(1)
    expect(controller.state).toMatchObject({ phase: 'failed', failure, fields: written('甲乙') })
  })

  it('保存状态与错误提示 / 需要登录后点保存成功，自动保存恢复', async () => {
    start(post(1, written('')))
    save.mockResolvedValueOnce(failed({ kind: 'login_required' }))
    controller.edit(written('甲'))
    await pass(3000)

    expect(await controller.flush()).toBe(true)
    controller.edit(written('甲乙'))
    await pass(3000)

    expect(save).toHaveBeenCalledTimes(3)
  })

  it('保存状态与错误提示 / 没收到回音后改回原样仍要再存', async () => {
    start(post(1, written('原样')))
    save.mockResolvedValueOnce(failed({ kind: 'network' }))
    controller.edit(written('改过'))
    await pass(3000)
    controller.edit(written('原样'))
    expect(controller.state.dirty).toBe(true)
    await pass(3000)

    expect(save).toHaveBeenLastCalledWith(ID, 1, written('原样'))
  })
})

describe('未保存内容的本机备份', () => {
  const kept = (body: string, baseVersion: number | null) => ({
    ...written(body),
    baseVersion,
    changedAt: '2026-12-27T13:00:00.000Z',
  })

  it('未保存内容的本机备份 / 恢复后用备份的版本号保存', async () => {
    start(post(5, written('别处写的')))
    controller.restore(kept('本机', 3))
    expect(controller.state).toMatchObject({
      phase: 'unsaved',
      dirty: true,
      fields: written('本机'),
      baseVersion: 3,
    })
    await pass(3000)

    expect(save.mock.calls).toEqual([[ID, 3, written('本机')]])
    expect(controller.state).toMatchObject({ phase: 'saved', baseVersion: 4 })
  })

  it('未保存内容的本机备份 / 恢复旧版本得 409：停下，版本号仍是备份的', async () => {
    start(post(5, written('别处写的')))
    save.mockResolvedValue(
      failed({ kind: 'conflict', version: 5, savedAt: '2026-12-27T13:30:00Z', status: 'draft' }),
    )
    controller.restore(kept('本机', 3))
    await pass(60_000)

    expect(save).toHaveBeenCalledTimes(1)
    expect(controller.state).toMatchObject({
      phase: 'failed',
      failure: { kind: 'conflict' },
      fields: written('本机'),
      baseVersion: 3,
    })
  })

  it('没创建成功就关掉的新文章 / 恢复后新建成一篇', async () => {
    start(null)
    controller.restore(kept('路上写的', null))
    await pass(3000)

    expect(create.mock.calls).toEqual([[ID, written('路上写的')]])
    expect(save).not.toHaveBeenCalled()
  })

  it('未保存内容的本机备份 / 备份时没建过而服务器是版本 1：用版本 1 保存', async () => {
    start(post(1, written('先到的')))
    controller.restore(kept('本机', null))
    expect(controller.state.baseVersion).toBe(1)
    await pass(3000)

    expect(save.mock.calls).toEqual([[ID, 1, written('本机')]])
    expect(create).not.toHaveBeenCalled()
  })

  it('未保存内容的本机备份 / 备份时没建过而服务器版本更大：进冲突，不保存', async () => {
    start(post(2, written('别处写的')))
    controller.restore(kept('本机', null))
    expect(controller.state).toMatchObject({
      phase: 'failed',
      dirty: true,
      fields: written('本机'),
      baseVersion: null,
      failure: { kind: 'conflict', version: 2 },
      conflict: { theirs: { version: 2, bodyMarkdown: '别处写的' } },
    })
    controller.edit(written('本机再改'))
    await pass(60_000)
    expect(await controller.flush()).toBe(false)

    expect(save).not.toHaveBeenCalled()
    expect(create).not.toHaveBeenCalled()
  })
})

describe('两处修改的冲突处理', () => {
  /** Edited here from version 1, while version 2 was saved elsewhere. */
  async function meet() {
    start(post(1, written('原样')))
    save.mockResolvedValueOnce(conflict(2))
    get.mockResolvedValue(found(2, written('甲')))
    controller.edit(written('乙'))
    await pass(3000)
  }

  it('手机与电脑先后保存 / 读一次别处的版本，停止自动保存，输入不变', async () => {
    await meet()
    expect(controller.state).toMatchObject({
      phase: 'failed',
      dirty: true,
      fields: written('乙'),
      baseVersion: 1,
      failure: { kind: 'conflict', version: 2 },
      conflict: { theirs: { version: 2, bodyMarkdown: '甲' } },
    })
    controller.edit(written('乙丙'))
    window.dispatchEvent(new Event('online'))
    await pass(60_000)
    expect(await controller.flush()).toBe(false)

    expect(get.mock.calls).toEqual([[ID]])
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('选择用本机内容 / 用别处的版本号保存，之后自动保存恢复', async () => {
    await meet()
    controller.edit(written('乙丙'))

    const done = controller.resolveMine()
    expect(controller.state).toMatchObject({ dirty: true, baseVersion: 2, conflict: undefined })
    expect(await done).toBe(true)

    expect(save).toHaveBeenLastCalledWith(ID, 2, written('乙丙'))
    expect(controller.state).toMatchObject({ phase: 'saved', dirty: false, failure: undefined })
    controller.edit(written('乙丙丁'))
    await pass(3000)
    expect(save).toHaveBeenLastCalledWith(ID, 3, written('乙丙丁'))
  })

  it('选择用本机内容 / 其间别处又改过：再进冲突，不覆盖', async () => {
    await meet()
    save.mockResolvedValueOnce(conflict(3))
    get.mockResolvedValue(found(3, written('甲甲')))

    expect(await controller.resolveMine()).toBe(false)

    expect(save).toHaveBeenCalledTimes(2)
    expect(controller.state).toMatchObject({
      fields: written('乙'),
      conflict: { theirs: { version: 3, bodyMarkdown: '甲甲' } },
    })
  })

  it('改用别处的版本 / 换掉输入内容，不发请求，接着写用新版本号', async () => {
    await meet()
    controller.resolveTheirs()

    expect(controller.state).toMatchObject({
      phase: 'saved',
      dirty: false,
      fields: written('甲'),
      post: { version: 2 },
      failure: undefined,
      conflict: undefined,
    })
    expect(onChange).toHaveBeenLastCalledWith(controller.state)
    await pass(60_000)
    expect(save).toHaveBeenCalledTimes(1)
    controller.edit(written('甲乙'))
    await pass(3000)
    expect(save).toHaveBeenLastCalledWith(ID, 2, written('甲乙'))
  })

  it('两处修改的冲突处理 / 没有冲突时两个选择都不起作用', async () => {
    start(post(1, written('原样')))
    controller.edit(written('乙'))
    controller.resolveTheirs()

    expect(await controller.resolveMine()).toBe(false)
    expect(controller.state.fields).toEqual(written('乙'))
    expect(save).not.toHaveBeenCalled()
  })

  it('两处修改的冲突处理 / 新建时遇到的冲突也能用本机内容覆盖', async () => {
    start(null)
    create.mockResolvedValue(existing(2, written('别处写的')))
    controller.edit(written('甲'))
    await controller.flush()

    expect(await controller.resolveMine()).toBe(true)

    expect(create).toHaveBeenCalledTimes(1)
    expect(save.mock.calls).toEqual([[ID, 2, written('甲')]])
  })

  it('两处修改的冲突处理 / 新建途中改成与别处相同：不把更早的内容存上去', async () => {
    start(null)
    const first = later<Awaited<ReturnType<AdminApi['create']>>>()
    create.mockReturnValueOnce(first.promise)
    controller.edit(written('甲'))
    const done = controller.flush()
    await pass(0)
    controller.edit(written('别处写的'))
    first.answer(existing(2, written('别处写的')))

    expect(await done).toBe(true)
    await pass(60_000)
    expect(save).not.toHaveBeenCalled()
    expect(controller.state).toMatchObject({
      phase: 'saved',
      dirty: false,
      fields: written('别处写的'),
      baseVersion: 2,
    })
  })

  it('两处修改的冲突处理 / 别处存的正好相同：不算冲突', async () => {
    start(post(1, written('原样')))
    save.mockResolvedValueOnce(conflict(2))
    get.mockResolvedValue(found(2, written('乙')))
    controller.edit(written('乙'))

    expect(await controller.flush()).toBe(true)
    expect(controller.state).toMatchObject({
      phase: 'saved',
      post: { version: 2 },
      conflict: undefined,
    })
  })

  it('两处修改的冲突处理 / 自己改成与别处相同：冲突消失', async () => {
    await meet()
    controller.edit(written('甲'))

    expect(controller.state).toMatchObject({
      phase: 'saved',
      dirty: false,
      baseVersion: 2,
      conflict: undefined,
    })
  })

  it('两处修改的冲突处理 / 冲突中改回原文：仍算未保存', async () => {
    await meet()
    controller.edit(written('原样'))

    expect(controller.state).toMatchObject({
      phase: 'failed',
      dirty: true,
      conflict: { theirs: { version: 2 } },
    })
  })

  it('两处修改的冲突处理 / 读不到别处的版本：说明原因，读到之前不再写', async () => {
    start(post(1, written('原样')))
    save.mockResolvedValue(conflict(2))
    get.mockResolvedValue(failed({ kind: 'network' }))
    controller.edit(written('乙'))
    await pass(3000)
    expect(controller.state).toMatchObject({ phase: 'failed', failure: { kind: 'network' } })
    controller.edit(written('乙丙'))
    await pass(3000)
    expect(save).toHaveBeenCalledTimes(1)

    get.mockResolvedValue(found(2, written('甲')))
    window.dispatchEvent(new Event('online'))
    await pass(0)

    expect(save).toHaveBeenCalledTimes(1)
    expect(controller.state.conflict).toMatchObject({ theirs: { version: 2 } })
  })

  /** The save is refused after the author has undone the change. */
  async function meetUnchanged(before: () => void = () => {}) {
    start(post(1, written('原样')))
    const first = later<Awaited<ReturnType<AdminApi['save']>>>()
    save.mockReturnValueOnce(first.promise)
    get.mockResolvedValue(found(2, written('甲')))
    controller.edit(written('乙'))
    const done = controller.flush()
    await pass(0)
    controller.edit(written('原样'))
    before()
    first.answer(conflict(2))
    return done
  }

  it('两处修改的冲突处理 / 本机没有未保存内容：只刷新并说明，下一次改动后不再说', async () => {
    expect(await meetUnchanged()).toBe(false)

    expect(controller.state).toMatchObject({
      phase: 'saved',
      dirty: false,
      fields: written('甲'),
      baseVersion: 2,
      conflict: undefined,
      failure: undefined,
      refreshed: true,
    })
    controller.edit(written('甲乙'))
    expect(controller.state.refreshed).toBe(false)
    await pass(3000)
    expect(save).toHaveBeenLastCalledWith(ID, 2, written('甲乙'))
  })

  it('两处修改的冲突处理 / 正在组字时不换掉输入内容', async () => {
    await meetUnchanged(() => controller.setComposing(true))
    expect(controller.state.fields).toEqual(written('原样'))

    controller.edit(written('原样丙'))
    controller.setComposing(false)
    await pass(3000)

    expect(save).toHaveBeenCalledTimes(1)
    expect(controller.state).toMatchObject({
      fields: written('原样丙'),
      conflict: { theirs: { version: 2 } },
    })
  })

  it('两处修改的冲突处理 / 恢复旧备份后改回服务器的内容，再改不冲突', async () => {
    start(post(5, written('服务器的')))
    controller.restore({
      ...written('本机'),
      baseVersion: 3,
      changedAt: '2026-12-27T13:00:00.000Z',
    })
    controller.edit(written('服务器的'))
    expect(controller.state).toMatchObject({ phase: 'saved', dirty: false, baseVersion: 5 })
    controller.edit(written('服务器的，接着写'))
    await pass(3000)

    expect(save.mock.calls).toEqual([[ID, 5, written('服务器的，接着写')]])
  })

  it('两处修改的冲突处理 / 读不到别处的版本后改回服务器的内容，再改不误报冲突', async () => {
    start(post(5, written('服务器的')))
    save.mockResolvedValueOnce(conflict(5))
    get.mockResolvedValueOnce(failed({ kind: 'network' }))
    controller.restore({
      ...written('本机'),
      baseVersion: 3,
      changedAt: '2026-12-27T13:00:00.000Z',
    })
    await pass(3000)
    controller.edit(written('服务器的'))
    controller.edit(written('服务器的，接着写'))
    await pass(3000)

    expect(save.mock.calls.slice(1)).toEqual([[ID, 5, written('服务器的，接着写')]])
    expect(controller.state).toMatchObject({ phase: 'saved', conflict: undefined })
    controller.edit(written('服务器的，再写'))
    await pass(3000)
    expect(get).toHaveBeenCalledTimes(2)
  })
})

describe('保存没收到回音', () => {
  const NO_ANSWER = failed({ kind: 'network' })

  /** A first save of 甲 over version 1 that gets no answer. */
  async function lose(failure: AdminFailure = { kind: 'network' }) {
    start(post(1, written('原样')))
    save.mockResolvedValueOnce(failed(failure))
    controller.edit(written('甲'))
    await pass(3000)
    expect(save.mock.calls).toEqual([[ID, 1, written('甲')]])
    expect(get).not.toHaveBeenCalled()
  }

  it.each<AdminFailure>([{ kind: 'network' }, { kind: 'server', status: 500 }])(
    '保存没收到回音_相同则接着保存：$kind',
    async (failure) => {
      await lose(failure)
      get.mockResolvedValue(found(2, written('甲')))
      controller.edit(written('甲乙'))
      const answer = later<Awaited<ReturnType<AdminApi['save']>>>()
      save.mockReturnValueOnce(answer.promise)
      await pass(3000)

      expect(get).toHaveBeenCalledTimes(1)
      expect(save).toHaveBeenCalledTimes(2)
      expect(save).toHaveBeenLastCalledWith(ID, 2, written('甲乙'))
      expect(controller.state.post?.version).toBe(2)
      answer.answer({ ok: true, data: post(3, written('甲乙')) })
      await pass(0)
      expect(controller.state).toMatchObject({ phase: 'saved', conflict: undefined })

      controller.edit(written('甲乙丙'))
      await pass(3000)
      expect(get).toHaveBeenCalledTimes(1)
    },
  )

  it('保存没收到回音_相同且没有新内容显示已保存不再发', async () => {
    await lose()
    get.mockResolvedValue(found(2, written('甲')))
    window.dispatchEvent(new Event('online'))
    await pass(0)

    expect(save).toHaveBeenCalledTimes(1)
    expect(controller.state).toMatchObject({
      phase: 'saved',
      dirty: false,
      post: { version: 2 },
      failure: undefined,
    })
  })

  it('保存没收到回音_版本号未变则用原版本号存', async () => {
    await lose()
    controller.edit(written('甲乙'))
    await pass(3000)

    expect(get).toHaveBeenCalledTimes(1)
    expect(save).toHaveBeenLastCalledWith(ID, 1, written('甲乙'))
    expect(controller.state.phase).toBe('saved')
  })

  it('保存没收到回音_不相同进冲突', async () => {
    await lose()
    get.mockResolvedValue(found(2, written('别处写的')))
    controller.edit(written('甲乙'))
    await pass(3000)

    expect(get).toHaveBeenCalledTimes(1)
    expect(save).toHaveBeenCalledTimes(1)
    expect(controller.state).toMatchObject({
      phase: 'failed',
      fields: written('甲乙'),
      conflict: { theirs: { version: 2, bodyMarkdown: '别处写的' } },
    })
  })

  it('保存没收到回音_回音丢失后两次重试断网再联网保存成功', async () => {
    await lose()
    get.mockResolvedValue(NO_ANSWER)
    controller.edit(written('甲乙'))
    await pass(3000)
    controller.edit(written('甲乙丙'))
    await pass(3000)
    expect(get).toHaveBeenCalledTimes(2)
    expect(save).toHaveBeenCalledTimes(1)
    expect(controller.state).toMatchObject({ phase: 'failed', failure: { kind: 'network' } })

    get.mockResolvedValue(found(2, written('甲')))
    window.dispatchEvent(new Event('online'))
    await pass(0)

    expect(save.mock.calls.slice(1)).toEqual([[ID, 2, written('甲乙丙')]])
    expect(controller.state).toMatchObject({ phase: 'saved', conflict: undefined })
  })

  it('保存没收到回音_读取得 5xx 后联网也再试', async () => {
    await lose()
    get.mockResolvedValue(failed({ kind: 'server', status: 502 }))
    window.dispatchEvent(new Event('online'))
    await pass(0)
    expect(controller.state.failure).toEqual({ kind: 'server', status: 502 })
    get.mockResolvedValue(found(2, written('甲')))
    window.dispatchEvent(new Event('online'))
    await pass(0)

    expect(controller.state.phase).toBe('saved')
  })

  it('保存没收到回音_迟到的旧请求致409再比一次相同则接着存', async () => {
    await lose()
    get
      .mockResolvedValueOnce(found(1, written('原样')))
      .mockResolvedValueOnce(found(2, written('甲')))
    save.mockResolvedValueOnce(conflict(2))
    controller.edit(written('甲乙'))
    await pass(3000)

    expect(get).toHaveBeenCalledTimes(2)
    expect(save.mock.calls.slice(1)).toEqual([
      [ID, 1, written('甲乙')],
      [ID, 2, written('甲乙')],
    ])
    expect(controller.state).toMatchObject({ phase: 'saved', conflict: undefined })
  })

  it('保存没收到回音_再比不同进冲突且不比第三次', async () => {
    await lose()
    get
      .mockResolvedValueOnce(found(1, written('原样')))
      .mockResolvedValueOnce(found(2, written('别处写的')))
    save.mockResolvedValueOnce(conflict(2))
    controller.edit(written('甲乙'))
    await pass(60_000)

    expect(get).toHaveBeenCalledTimes(2)
    expect(save).toHaveBeenCalledTimes(2)
    expect(controller.state.conflict).toMatchObject({ theirs: { version: 2 } })
  })

  it('保存没收到回音_再比相同后又得409：进冲突，不再接着存', async () => {
    await lose()
    get
      .mockResolvedValueOnce(found(1, written('原样')))
      .mockResolvedValueOnce(found(2, written('甲')))
      .mockResolvedValue(found(3, written('别处写的')))
    save.mockResolvedValueOnce(conflict(2)).mockResolvedValueOnce(conflict(3))
    controller.edit(written('甲乙'))
    await pass(60_000)

    expect(save).toHaveBeenCalledTimes(3)
    expect(controller.state.conflict).toMatchObject({ theirs: { version: 3 } })
  })

  it('保存没收到回音_接着发的又没回音：之后和新的那份比', async () => {
    await lose()
    get.mockResolvedValueOnce(found(2, written('甲')))
    save.mockResolvedValueOnce(NO_ANSWER)
    controller.edit(written('甲乙'))
    await pass(3000)
    get.mockResolvedValue(found(3, written('甲乙')))
    controller.edit(written('甲乙丙'))
    await pass(3000)

    expect(save).toHaveBeenLastCalledWith(ID, 3, written('甲乙丙'))
    expect(controller.state.phase).toBe('saved')
  })

  it('保存没收到回音_没存上、接着又被拒绝后改回原样，仍要再存', async () => {
    await lose()
    save.mockResolvedValueOnce(failed({ kind: 'validation', errors: [] }))
    controller.edit(written('甲乙'))
    await pass(3000)
    controller.edit(written('原样'))
    expect(controller.state.dirty).toBe(true)
    await pass(3000)

    expect(save).toHaveBeenLastCalledWith(ID, 1, written('原样'))
  })

  it('保存没收到回音_503auth_unavailable不记', async () => {
    await lose({ kind: 'auth_unavailable' })
    controller.edit(written('甲乙'))
    await pass(3000)

    expect(get).not.toHaveBeenCalled()
    expect(save).toHaveBeenLastCalledWith(ID, 1, written('甲乙'))
  })
})

describe('新建重试不产生重复草稿：没收到回音后清空', () => {
  async function loseCreate() {
    start(null)
    create.mockResolvedValueOnce(failed({ kind: 'network' }))
    controller.edit(written('甲'))
    await pass(3000)
    controller.edit(BLANK)
  }

  it('新建重试不产生重复草稿 / 其实已建成：清空也存上去', async () => {
    await loseCreate()
    expect(controller.state.dirty).toBe(true)
    get.mockResolvedValue(found(1, written('甲')))
    await pass(3000)

    expect(create).toHaveBeenCalledTimes(1)
    expect(save.mock.calls).toEqual([[ID, 1, BLANK]])
    expect(controller.state).toMatchObject({ phase: 'saved', dirty: false })
  })

  it('什么都不填 / 其实没建成：不创建空草稿', async () => {
    await loseCreate()
    await pass(60_000)

    expect(get).toHaveBeenCalledTimes(1)
    expect(create).toHaveBeenCalledTimes(1)
    expect(save).not.toHaveBeenCalled()
    expect(controller.state).toMatchObject({
      phase: 'unsaved',
      dirty: false,
      post: null,
      failure: undefined,
    })
  })

  it('新建重试不产生重复草稿 / 已建成又被别处改过：清空时进冲突', async () => {
    await loseCreate()
    get.mockResolvedValue(found(2, written('别处写的')))
    await pass(3000)

    expect(save).not.toHaveBeenCalled()
    expect(controller.state).toMatchObject({
      fields: BLANK,
      conflict: { theirs: { version: 2 } },
    })
  })

  it('新建重试不产生重复草稿 / 查询途中又写成与别处相同：不清空别处的内容', async () => {
    await loseCreate()
    const latest = later<Awaited<ReturnType<AdminApi['get']>>>()
    get.mockReturnValueOnce(latest.promise)
    await pass(3000)
    controller.edit(written('别处写的'))
    latest.answer(found(2, written('别处写的')))
    await pass(60_000)

    expect(save).not.toHaveBeenCalled()
    expect(controller.state).toMatchObject({
      phase: 'saved',
      dirty: false,
      fields: written('别处写的'),
      baseVersion: 2,
    })
  })

  it('新建重试不产生重复草稿 / 查不到结果：不写，等下一次', async () => {
    await loseCreate()
    get.mockResolvedValue(failed({ kind: 'network' }))
    await pass(60_000)

    expect(create).toHaveBeenCalledTimes(1)
    expect(save).not.toHaveBeenCalled()
    expect(controller.state).toMatchObject({ phase: 'failed', dirty: true })
  })
})
