import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  AdminApi,
  AdminFailure,
  AdminPost,
  PostFields,
  PostInputFields,
} from '@/lib/admin-api'
import { keepBackup, listBackups, setBackupScope, type Backup } from './backup'
import { actionErrors, createSaveController, type SaveController } from './saveController'

const ID = '00000000-0000-4000-8000-000000000001'
const NEXT_ID = '00000000-0000-4000-8000-000000000002'
// Says nothing about the language, which has tests of its own (文章语言).
const BLANK = {
  title: '',
  summary: '',
  slug: '',
  bodyMarkdown: '',
  tags: [],
} as unknown as PostFields

const create = vi.fn<AdminApi['create']>()
const save = vi.fn<AdminApi['save']>()
const get = vi.fn<AdminApi['get']>()
const publish = vi.fn<AdminApi['publish']>()
const unpublish = vi.fn<AdminApi['unpublish']>()
const discard = vi.fn<AdminApi['discard']>()
const submit = vi.fn<AdminApi['submit']>()
const withdraw = vi.fn<AdminApi['withdraw']>()
const remove = vi.fn<AdminApi['remove']>()
const newId = vi.fn<() => string>()
const onIdChange = vi.fn()
const onChange = vi.fn()
let controller: SaveController

const written = (body: string): PostFields => ({ ...BLANK, bodyMarkdown: body })
/** As sent: without `tags` while the author has not changed them. */
const wrote = (bodyMarkdown: string) => ({ title: '', summary: '', slug: '', bodyMarkdown })

function post(version: number, fields: PostFields, over: Partial<AdminPost> = {}): AdminPost {
  return {
    id: ID,
    ...fields,
    status: 'draft',
    language: 'zh',
    version,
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
    api: { create, save, get, publish, unpublish, discard, submit, withdraw, remove },
    id: ID,
    post: from,
    newId,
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
  setBackupScope(null)
  newId.mockReturnValue(NEXT_ID)
  create.mockImplementation(async (_, fields) => created({ ...BLANK, ...fields }))
  save.mockImplementation(async (_, version, fields) => ({
    ok: true,
    data: post(version + 1, { ...BLANK, ...fields }),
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

    expect(save.mock.calls).toEqual([[ID, 4, wrote('新')]])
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

    expect(save.mock.calls).toEqual([[ID, 1, wrote('甲拼')]])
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

    expect(save.mock.calls).toEqual([[ID, 1, wrote('拼')]])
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

    expect(save.mock.calls[1]).toEqual([ID, 2, wrote('一二三')])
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

    expect(save.mock.calls[1]).toEqual([ID, 2, wrote('前面后续')])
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

    expect(save.mock.calls[1]).toEqual([ID, 2, wrote('原样')])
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

    expect(save.mock.calls[1]).toEqual([ID, 2, wrote('原样')])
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

    expect(save).toHaveBeenLastCalledWith(ID, 1, wrote('甲乙'))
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

    expect(create.mock.calls).toEqual([[ID, wrote('甲')]])
    expect(save.mock.calls).toEqual([[ID, 1, wrote('甲乙')]])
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
      [ID, wrote('甲')],
      [ID, wrote('甲乙')],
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

  it('新建重试_200版本1但不是本页发过的内容则进冲突', async () => {
    start(null)
    create.mockResolvedValue(existing(1, written('另一页写的')))
    controller.edit(written('甲乙'))

    expect(await controller.flush()).toBe(false)
    controller.edit(written('甲乙丙'))
    await pass(60_000)

    expect(save).not.toHaveBeenCalled()
    expect(controller.state).toMatchObject({
      phase: 'failed',
      dirty: true,
      fields: written('甲乙丙'),
      conflict: { theirs: { version: 1, bodyMarkdown: '另一页写的' } },
    })
    expect(await controller.resolveMine()).toBe(true)
    expect(save.mock.calls).toEqual([[ID, 1, wrote('甲乙丙')]])
  })

  it.each<AdminFailure>([{ kind: 'network' }, { kind: 'server', status: 500 }])(
    '新建重试_第一份到了没回音、第二份内容不同：接着保存：$kind',
    async (failure) => {
      start(null)
      create
        .mockResolvedValueOnce(failed(failure))
        .mockResolvedValueOnce(existing(1, written('甲')))
      controller.edit(written('甲'))
      await pass(3000)
      controller.edit(written('甲乙'))
      await pass(3000)

      expect(save.mock.calls).toEqual([[ID, 1, wrote('甲乙')]])
      expect(controller.state).toMatchObject({ phase: 'saved', conflict: undefined })
    },
  )

  it.each(['甲', '甲乙'])(
    '新建重试_连着两份都没回音，服务器上是「%s」：认得出来',
    async (arrived) => {
      start(null)
      create
        .mockResolvedValueOnce(failed({ kind: 'network' }))
        .mockResolvedValueOnce(failed({ kind: 'server', status: 502 }))
        .mockResolvedValueOnce(existing(1, written(arrived)))
      for (const text of ['甲', '甲乙', '甲乙丙']) {
        controller.edit(written(text))
        await pass(3000)
      }

      expect(save.mock.calls).toEqual([[ID, 1, wrote('甲乙丙')]])
      expect(controller.state).toMatchObject({ phase: 'saved', conflict: undefined })
    },
  )

  it('新建重试_肯定没建成的那份不算本页发过的', async () => {
    start(null)
    create
      .mockResolvedValueOnce(failed({ kind: 'auth_unavailable' }))
      .mockResolvedValueOnce(existing(1, written('甲')))
    controller.edit(written('甲'))
    await pass(3000)
    controller.edit(written('甲乙'))
    await pass(3000)

    expect(save).not.toHaveBeenCalled()
    expect(controller.state.conflict).toMatchObject({ theirs: { bodyMarkdown: '甲' } })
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
      [ID, wrote('甲')],
      [NEXT_ID, wrote('甲')],
    ])
    controller.edit(written('甲乙'))
    await controller.flush()
    expect(save).toHaveBeenCalledWith(NEXT_ID, 1, wrote('甲乙'))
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

describe('草稿数量上限', () => {
  const FULL = failed({ kind: 'draft_limit', limit: 100 })

  it('草稿数量上限 / 到达上限：不自己重发，输入与本机备份保留，手动保存可再试', async () => {
    start(null)
    create.mockResolvedValue(FULL)
    controller.edit(written('新的一篇'))
    await pass(3000)
    controller.edit(written('新的一篇续'))
    await pass(60_000)
    window.dispatchEvent(new Event('online'))
    await pass(0)

    expect(create).toHaveBeenCalledTimes(1)
    expect(controller.state).toMatchObject({
      phase: 'failed',
      dirty: true,
      post: null,
      fields: written('新的一篇续'),
      failure: { kind: 'draft_limit', limit: 100 },
    })

    create.mockResolvedValue(created(written('新的一篇续')))
    expect(await controller.flush()).toBe(true)
    expect(create).toHaveBeenCalledTimes(2)
  })

  it('草稿数量上限 / 到达上限：从未建成就点发布，不发布也不重发', async () => {
    start(null)
    create.mockResolvedValue(FULL)
    controller.edit(written('新的一篇'))

    const result = await controller.act('publish', controller.state)
    await pass(60_000)

    expect(result).toEqual(FULL)
    expect(publish).not.toHaveBeenCalled()
    expect(create).toHaveBeenCalledTimes(1)
    expect(controller.state).toMatchObject({
      phase: 'failed',
      dirty: true,
      fields: written('新的一篇'),
      failure: { kind: 'draft_limit', limit: 100 },
    })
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
      expect(save).toHaveBeenLastCalledWith(ID, 1, wrote('甲乙'))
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

    expect(save).toHaveBeenLastCalledWith(ID, 1, wrote('原样'))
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

    expect(save.mock.calls).toEqual([[ID, 3, wrote('本机')]])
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

    expect(create.mock.calls).toEqual([[ID, wrote('路上写的')]])
    expect(save).not.toHaveBeenCalled()
  })

  it('未保存内容的本机备份 / 备份时没建过而服务器是版本 1：进冲突，不保存', async () => {
    start(post(1, written('先到的')))
    controller.restore(kept('本机', null))
    await pass(60_000)

    expect(save).not.toHaveBeenCalled()
    expect(create).not.toHaveBeenCalled()
    expect(controller.state).toMatchObject({
      phase: 'failed',
      dirty: true,
      fields: written('本机'),
      baseVersion: null,
      conflict: { theirs: { version: 1, bodyMarkdown: '先到的' } },
    })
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

    expect(save).toHaveBeenLastCalledWith(ID, 2, wrote('乙丙'))
    expect(controller.state).toMatchObject({ phase: 'saved', dirty: false, failure: undefined })
    controller.edit(written('乙丙丁'))
    await pass(3000)
    expect(save).toHaveBeenLastCalledWith(ID, 3, wrote('乙丙丁'))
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
    expect(save).toHaveBeenLastCalledWith(ID, 2, wrote('甲乙'))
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
    expect(save.mock.calls).toEqual([[ID, 2, wrote('甲')]])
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
    expect(save).toHaveBeenLastCalledWith(ID, 2, wrote('甲乙'))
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

    expect(save.mock.calls).toEqual([[ID, 5, wrote('服务器的，接着写')]])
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

    expect(save.mock.calls.slice(1)).toEqual([[ID, 5, wrote('服务器的，接着写')]])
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
    expect(save.mock.calls).toEqual([[ID, 1, wrote('甲')]])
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
      expect(save).toHaveBeenLastCalledWith(ID, 2, wrote('甲乙'))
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
    expect(save).toHaveBeenLastCalledWith(ID, 1, wrote('甲乙'))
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

    expect(save.mock.calls.slice(1)).toEqual([[ID, 2, wrote('甲乙丙')]])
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
      [ID, 1, wrote('甲乙')],
      [ID, 2, wrote('甲乙')],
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

    expect(save).toHaveBeenLastCalledWith(ID, 3, wrote('甲乙丙'))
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

    expect(save).toHaveBeenLastCalledWith(ID, 1, wrote('原样'))
  })

  it('保存没收到回音_503auth_unavailable不记', async () => {
    await lose({ kind: 'auth_unavailable' })
    controller.edit(written('甲乙'))
    await pass(3000)

    expect(get).not.toHaveBeenCalled()
    expect(save).toHaveBeenLastCalledWith(ID, 1, wrote('甲乙'))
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
    expect(save.mock.calls).toEqual([[ID, 1, wrote('')]])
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

  it('新建重试不产生重复草稿 / 版本 1 是另一页建的：清空时进冲突', async () => {
    await loseCreate()
    get.mockResolvedValue(found(1, written('另一页写的')))
    await pass(60_000)

    expect(save).not.toHaveBeenCalled()
    expect(controller.state).toMatchObject({
      fields: BLANK,
      conflict: { theirs: { version: 1, bodyMarkdown: '另一页写的' } },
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

describe('发布、下线与放弃', () => {
  const ONLINE = {
    status: 'published',
    publicSlug: 'a',
    publishedAt: '2026-12-20T00:00:00Z',
    publicUpdatedAt: '2026-12-20T00:00:00Z',
  } as const
  const NETWORK: AdminFailure = { kind: 'network' }
  const answer = (data: AdminPost) => ({ ok: true, data }) as const
  const calls = { publish, unpublish, discard }

  /** For each action: the post before it, and after it was done. */
  const CASES = {
    publish: {
      from: post(3, written('内容')),
      wanted: post(4, written('内容'), ONLINE),
    },
    unpublish: {
      from: post(3, written('内容'), ONLINE),
      wanted: post(4, written('内容'), { ...ONLINE, status: 'unpublished' }),
    },
    discard: {
      from: post(3, written('内容'), { ...ONLINE, hasUnpublishedChanges: true }),
      wanted: post(4, written('线上'), ONLINE),
    },
  } as const
  const KINDS = ['publish', 'unpublish', 'discard'] as const

  it.each(KINDS)('%s_成功后状态与版本号跟着响应', async (kind) => {
    const { from, wanted } = CASES[kind]
    start(from)
    calls[kind].mockResolvedValue(answer(wanted))

    expect(await controller.act(kind, controller.state)).toEqual({ ok: true, data: wanted })

    expect(calls[kind].mock.calls).toEqual([[ID, 3]])
    expect(get).not.toHaveBeenCalled()
    expect(controller.state).toMatchObject({
      phase: 'saved',
      dirty: false,
      unconfirmed: false,
      post: wanted,
      fields: written(wanted.bodyMarkdown),
    })
    expect(onChange).toHaveBeenLastCalledWith(controller.state)
  })

  describe('发布成功后告诉作者', () => {
    const CHANGED = post(3, written('内容'), { ...ONLINE, hasUnpublishedChanges: true })

    async function succeed(from: AdminPost) {
      start(from)
      publish.mockResolvedValue(answer(CASES.publish.wanted))
      await controller.act('publish', controller.state)
    }

    it.each([
      ['首次发布', CASES.publish.from, 'published'],
      ['下线后再发布', { ...CASES.unpublish.wanted, version: 3 }, 'published'],
      ['更新', CHANGED, 'updated'],
    ] as const)('发布与更新的确认_%s成功：记下来，下一次改动后去掉', async (_, from, shown) => {
      await succeed(from)
      expect(controller.state.shown).toBe(shown)
      expect(onChange).toHaveBeenLastCalledWith(controller.state)
      await controller.flush()
      expect(controller.state.shown).toBe(shown)
      controller.edit(written('接着写'))

      expect(controller.state.shown).toBeUndefined()
      controller.edit(written('内容'))
      expect(controller.state.shown).toBeUndefined()
    })

    it.each(['unpublish', 'discard'] as const)('%s_成功：不说已发布', async (kind) => {
      await succeed(CHANGED)
      calls[kind].mockResolvedValue(answer(CASES[kind].wanted))
      await controller.act(kind, controller.state)

      expect(controller.state.shown).toBeUndefined()
    })

    it('发布与更新的确认_没发布成：不说已发布', async () => {
      start(CASES.publish.from)
      publish.mockResolvedValue(failed({ kind: 'server', status: 403 }))
      await controller.act('publish', controller.state)

      expect(controller.state.shown).toBeUndefined()
    })

    it.each([
      [CASES.publish.from, 'published'],
      [CHANGED, 'updated'],
    ] as const)('已经成功但响应丢失_同样告诉作者：%#', async (from, shown) => {
      start(from)
      publish.mockResolvedValue(failed(NETWORK))
      get.mockResolvedValue(answer(CASES.publish.wanted))
      await controller.act('publish', controller.state)

      expect(controller.state.shown).toBe(shown)
    })

    it('已经成功但响应丢失_先没确认成功、联网后认出来：同样告诉作者', async () => {
      start(CASES.publish.from)
      publish.mockResolvedValue(failed(NETWORK))
      get.mockResolvedValueOnce(failed(NETWORK))
      await controller.act('publish', controller.state)
      expect(controller.state.shown).toBeUndefined()
      get.mockResolvedValue(answer(CASES.publish.wanted))
      window.dispatchEvent(new Event('online'))
      await pass(0)

      expect(controller.state).toMatchObject({ shown: 'published', action: undefined })
    })

    it('已经成功但响应丢失_认出来之前又改过：读者看到的不是现在的内容，不说', async () => {
      start(CASES.publish.from)
      publish.mockResolvedValue(failed(NETWORK))
      get.mockResolvedValueOnce(failed(NETWORK))
      await controller.act('publish', controller.state)
      get.mockResolvedValue(answer(CASES.publish.wanted))
      controller.edit(written('接着写'))
      await pass(3000)

      expect(controller.state).toMatchObject({ phase: 'saved', action: undefined })
      expect(controller.state.shown).toBeUndefined()
    })
  })

  it.each(['publish', 'unpublish'] as const)('%s_先保存再用新版本号做', async (kind) => {
    start(CASES[kind].from)
    save.mockResolvedValue(answer(post(4, written('改过'), { status: CASES[kind].from.status })))
    calls[kind].mockResolvedValue(answer(post(5, written('改过'))))
    controller.edit(written('改过'))

    await controller.act(kind, controller.state)

    expect(save.mock.calls).toEqual([[ID, 3, wrote('改过')]])
    expect(calls[kind].mock.calls).toEqual([[ID, 4]])
  })

  it('发布_新文章先建再发', async () => {
    start(null)
    publish.mockResolvedValue(answer(post(2, written('甲'), ONLINE)))
    controller.edit(written('甲'))
    await controller.act('publish', controller.state)

    expect(create).toHaveBeenCalledTimes(1)
    expect(publish.mock.calls).toEqual([[ID, 1]])
  })

  it('发布_连点两次只发一次', async () => {
    start(CASES.publish.from)
    publish.mockResolvedValue(answer(CASES.publish.wanted))

    await Promise.all([
      controller.act('publish', controller.state),
      controller.act('publish', controller.state),
    ])

    expect(publish).toHaveBeenCalledTimes(1)
  })

  it('发布_保存失败不发布', async () => {
    start(CASES.publish.from)
    save.mockResolvedValue(failed(NETWORK))
    controller.edit(written('改过'))

    expect(await controller.act('publish', controller.state)).toEqual(failed(NETWORK))

    expect(publish).not.toHaveBeenCalled()
    expect(controller.state).toMatchObject({ phase: 'failed', failure: NETWORK, action: undefined })
  })

  it('发布_只发布确认时的内容，途中新输入的留到之后保存', async () => {
    start(CASES.publish.from)
    const first = later<Awaited<ReturnType<AdminApi['save']>>>()
    save.mockReturnValueOnce(first.promise)
    publish.mockResolvedValue(answer(post(5, written('确认时'), ONLINE)))
    controller.edit(written('确认时'))
    const done = controller.act('publish', controller.state)
    controller.edit(written('之后写的'))
    await pass(3000)
    first.answer(answer(post(4, written('确认时'))))
    await done

    expect(publish.mock.calls).toEqual([[ID, 4]])
    expect(controller.state).toMatchObject({ dirty: true, fields: written('之后写的') })
    await pass(3000)
    expect(save).toHaveBeenLastCalledWith(ID, 5, wrote('之后写的'))
    expect(save.mock.invocationCallOrder[1]).toBeGreaterThan(publish.mock.invocationCallOrder[0]!)
  })

  it('发布与更新的确认_发布前服务器上已不是确认时看到的内容：一次都不发，要再确认', async () => {
    start(CASES.publish.from)
    const first = later<Awaited<ReturnType<AdminApi['save']>>>()
    save.mockReturnValueOnce(first.promise)
    save.mockResolvedValueOnce(answer(post(5, written('乙'))))
    publish.mockResolvedValue(answer(post(6, written('乙'), ONLINE)))
    controller.edit(written('更早的'))
    void controller.flush()
    await pass(0)
    controller.edit(written('甲'))
    // The save of 甲 waits behind the one in flight, and takes what is here when it is its turn.
    const done = controller.act('publish', controller.state)
    controller.edit(written('乙'))
    first.answer(answer(post(4, written('更早的'))))

    expect(await done).toMatchObject({ ok: false, failure: { kind: 'conflict' } })
    expect(save).toHaveBeenLastCalledWith(ID, 4, wrote('乙'))
    expect(publish).not.toHaveBeenCalled()
    expect(controller.state).toMatchObject({ refreshed: true, fields: written('乙') })

    await controller.act('publish', controller.state)
    expect(publish.mock.calls).toEqual([[ID, 5]])
  })

  it('发布_字段不合格：记下原因与当时的内容，仍可接着写', async () => {
    start(CASES.publish.from)
    const failure: AdminFailure = {
      kind: 'validation',
      errors: [{ field: 'summary', code: 'required', message: '请填写摘要' }],
    }
    publish.mockResolvedValue(failed(failure))

    expect(await controller.act('publish', controller.state)).toEqual(failed(failure))

    expect(get).not.toHaveBeenCalled()
    expect(controller.state).toMatchObject({
      phase: 'saved',
      unconfirmed: false,
      action: { kind: 'publish', failure, unsure: false, fields: written('内容') },
    })
  })

  it('发布_直接得到 409：读一次，不自己重做', async () => {
    start(CASES.publish.from)
    publish.mockResolvedValue(conflict(4))
    get.mockResolvedValue(answer(post(4, written('内容'), { ...ONLINE, status: 'unpublished' })))

    expect(await controller.act('publish', controller.state)).toMatchObject({
      failure: { kind: 'conflict' },
    })

    expect(publish).toHaveBeenCalledTimes(1)
    expect(get).toHaveBeenCalledTimes(1)
    expect(controller.state).toMatchObject({
      refreshed: true,
      post: { version: 4, status: 'unpublished' },
      action: undefined,
    })
  })

  it('发布_409 后读不到最新内容：下一次先读', async () => {
    start(CASES.publish.from)
    publish.mockResolvedValueOnce(conflict(4))
    get.mockResolvedValueOnce(failed(NETWORK))
    await controller.act('publish', controller.state)
    get.mockResolvedValue(answer(post(4, written('别处写的'))))

    await controller.act('publish', controller.state)

    expect(publish).toHaveBeenCalledTimes(1)
    expect(controller.state).toMatchObject({ refreshed: true, fields: written('别处写的') })
  })

  it.each(KINDS)('%s_冲突没解决时不发请求', async (kind) => {
    start(CASES[kind].from)
    save.mockResolvedValue(conflict(4))
    get.mockResolvedValue(answer(post(4, written('别处写的'))))
    controller.edit(written('本机'))
    await pass(3000)
    expect(controller.state.conflict).toBeDefined()

    expect((await controller.act(kind, controller.state)).ok).toBe(false)

    expect(calls[kind]).not.toHaveBeenCalled()
    expect(controller.state.conflict).toBeDefined()
  })

  it.each(KINDS)('%s_停用后不再发', async (kind) => {
    start(CASES[kind].from)
    const done = controller.act(kind, controller.state)
    controller.dispose()
    await done

    expect(calls[kind]).not.toHaveBeenCalled()
  })

  describe('放弃修改', () => {
    const { from, wanted } = CASES.discard

    it('放弃修改_取消待发的自动保存，成功后换成响应的内容', async () => {
      start(from)
      discard.mockResolvedValue(answer(wanted))
      controller.edit(written('还没存'))

      await controller.act('discard', controller.state)
      await pass(60_000)

      expect(save).not.toHaveBeenCalled()
      expect(controller.state).toMatchObject({ dirty: false, fields: written('线上') })
    })

    it('放弃修改_等在途保存结束用它的版本号，排队中的保存不发', async () => {
      start(from)
      const first = later<Awaited<ReturnType<AdminApi['save']>>>()
      save.mockReturnValueOnce(first.promise)
      discard.mockResolvedValue(answer(post(5, written('线上'), ONLINE)))
      controller.edit(written('一'))
      await pass(3000)
      controller.edit(written('一二'))
      await pass(3000)
      const done = controller.act('discard', controller.state)
      await pass(0)
      expect(discard).not.toHaveBeenCalled()
      first.answer(answer(post(4, written('一'), { ...ONLINE, hasUnpublishedChanges: true })))
      await done
      await pass(60_000)

      expect(save).toHaveBeenCalledTimes(1)
      expect(discard.mock.calls).toEqual([[ID, 4]])
      expect(controller.state.fields).toEqual({ ...written('线上'), language: 'zh' })
    })

    it('放弃修改_没有可放弃的修改：版本号不变，照常用响应替换', async () => {
      start(post(3, written('线上'), ONLINE))
      discard.mockResolvedValue(answer(post(3, written('线上'), ONLINE)))
      controller.edit(written('只在本机'))

      await controller.act('discard', controller.state)

      expect(controller.state).toMatchObject({
        phase: 'saved',
        fields: written('线上'),
        post: { version: 3 },
      })
    })

    it('放弃修改_途中新输入的内容保留并保存', async () => {
      start(from)
      const reply = later<Awaited<ReturnType<AdminApi['discard']>>>()
      discard.mockReturnValueOnce(reply.promise)
      const done = controller.act('discard', controller.state)
      controller.edit(written('新写的'))
      reply.answer(answer(wanted))
      await done
      expect(controller.state).toMatchObject({ dirty: true, fields: written('新写的') })
      await pass(3000)

      expect(save.mock.calls).toEqual([[ID, 4, wrote('新写的')]])
    })

    it('放弃修改_肯定没做成时，没存的内容照常自动保存', async () => {
      start(from)
      discard.mockResolvedValue(failed({ kind: 'auth_unavailable' }))
      controller.edit(written('还没存'))
      await controller.act('discard', controller.state)
      await pass(3000)

      expect(save.mock.calls).toEqual([[ID, 3, wrote('还没存')]])
    })

    it('放弃修改_之前的保存没有回音：先读再放弃', async () => {
      start(from)
      save.mockResolvedValueOnce(failed(NETWORK))
      controller.edit(written('一'))
      await pass(3000)
      get.mockResolvedValue(
        answer(post(4, written('一'), { ...ONLINE, hasUnpublishedChanges: true })),
      )
      discard.mockResolvedValue(answer(post(5, written('线上'), ONLINE)))

      await controller.act('discard', controller.state)

      expect(discard.mock.calls).toEqual([[ID, 4]])
      expect(controller.state).toMatchObject({ phase: 'saved', fields: written('线上') })
    })

    it('放弃修改_恢复的旧备份而服务器已更新：不丢掉没看过的别处内容', async () => {
      start(post(5, written('别处写的'), { ...ONLINE, hasUnpublishedChanges: true }))
      controller.restore({
        ...written('旧备份'),
        baseVersion: 3,
        changedAt: '2026-12-27T13:00:00.000Z',
      })
      await controller.act('discard', controller.state)
      await pass(60_000)

      expect(discard).not.toHaveBeenCalled()
      expect(save).not.toHaveBeenCalled()
      expect(controller.state).toMatchObject({
        fields: written('旧备份'),
        conflict: { theirs: { version: 5 } },
      })
    })

    it('放弃修改_内容被别处改过而本机有没存的内容：显示两份', async () => {
      start(from)
      discard.mockResolvedValue(conflict(4))
      get.mockResolvedValue(
        answer(post(4, written('别处写的'), { ...ONLINE, hasUnpublishedChanges: true })),
      )
      controller.edit(written('还没存'))
      await controller.act('discard', controller.state)

      expect(controller.state).toMatchObject({
        fields: written('还没存'),
        conflict: { theirs: { bodyMarkdown: '别处写的' } },
        action: { kind: 'discard', failure: { kind: 'conflict' } },
      })
      controller.resolveTheirs()
      expect(controller.state.action).toBeUndefined()
    })
  })

  describe('发布、下线与放弃的响应丢失', () => {
    /** The action gets no answer and reading fails as well: 「没确认成功」. */
    async function lose(kind: (typeof KINDS)[number]) {
      start(CASES[kind].from)
      calls[kind].mockResolvedValueOnce(failed(NETWORK))
      get.mockResolvedValueOnce(failed(NETWORK))
      const result = await controller.act(kind, controller.state)
      expect(result).toEqual(failed(NETWORK))
      expect(controller.state).toMatchObject({
        phase: 'saved',
        unconfirmed: true,
        action: { kind, unsure: true },
        fields: written('内容'),
      })
      get.mockClear()
    }

    it.each(KINDS)('%s_响应丢失_已是要的结果按成功处理', async (kind) => {
      const { from, wanted } = CASES[kind]
      start(from)
      calls[kind].mockResolvedValue(failed(NETWORK))
      get.mockResolvedValue(answer(wanted))

      expect(await controller.act(kind, controller.state)).toEqual({ ok: true, data: wanted })

      expect(calls[kind]).toHaveBeenCalledTimes(1)
      expect(controller.state).toMatchObject({
        phase: 'saved',
        unconfirmed: false,
        conflict: undefined,
        action: undefined,
        post: wanted,
        fields: written(wanted.bodyMarkdown),
      })
    })

    it.each(KINDS)('%s_响应丢失_没做成且内容未变则用最新版本号再做一次', async (kind) => {
      const { from } = CASES[kind]
      start(from)
      const done = { ...CASES[kind].wanted, version: 6 }
      calls[kind].mockResolvedValueOnce(failed(NETWORK)).mockResolvedValueOnce(answer(done))
      get.mockResolvedValue(answer({ ...from, version: 5 }))

      expect(await controller.act(kind, controller.state)).toEqual({ ok: true, data: done })

      expect(calls[kind].mock.calls).toEqual([
        [ID, 3],
        [ID, 5],
      ])
      expect(controller.state).toMatchObject({ unconfirmed: false, post: done })
    })

    it.each(KINDS)('%s_响应丢失_内容被别处改过进冲突且不重做', async (kind) => {
      const { from } = CASES[kind]
      start(from)
      calls[kind].mockResolvedValue(failed(NETWORK))
      get.mockResolvedValue(answer({ ...from, ...written('别处写的'), version: 4 }))

      expect(await controller.act(kind, controller.state)).toMatchObject({
        failure: { kind: 'conflict' },
      })

      expect(calls[kind]).toHaveBeenCalledTimes(1)
      // Nothing here was unsaved, so there is nothing to choose about (design D8).
      expect(controller.state).toMatchObject({
        refreshed: true,
        unconfirmed: false,
        fields: written('别处写的'),
      })
    })

    it('下线_响应丢失_已下线但内容被别处改过：不拿本机旧内容去覆盖', async () => {
      const { from, wanted } = CASES.unpublish
      start(from)
      unpublish.mockResolvedValue(failed(NETWORK))
      get.mockResolvedValue(answer({ ...wanted, ...written('别处写的'), version: 5 }))
      await controller.act('unpublish', controller.state)
      await pass(60_000)

      expect(save).not.toHaveBeenCalled()
      expect(controller.state).toMatchObject({
        refreshed: true,
        post: { status: 'unpublished' },
        fields: written('别处写的'),
      })
    })

    it.each(KINDS)('%s_响应丢失_再做得到409时重读判断', async (kind) => {
      const { from, wanted } = CASES[kind]
      start(from)
      calls[kind].mockResolvedValueOnce(failed(NETWORK)).mockResolvedValueOnce(conflict(4))
      get.mockResolvedValueOnce(answer(from)).mockResolvedValueOnce(answer(wanted))

      expect(await controller.act(kind, controller.state)).toEqual({ ok: true, data: wanted })

      expect(calls[kind]).toHaveBeenCalledTimes(2)
      expect(controller.state).toMatchObject({ unconfirmed: false, conflict: undefined })
    })

    it.each(
      KINDS.flatMap((kind) =>
        (
          [
            'auth_unavailable',
            'login_required',
            'still_unauthenticated',
            'mfa_required',
            'not_author',
          ] as const
        ).map((second) => [kind, second] as const),
      ),
    )('%s_响应丢失_再做时得%s：第一次仍可能到，没确认成功', async (kind, second) => {
      const { from } = CASES[kind]
      start(from)
      calls[kind]
        .mockResolvedValueOnce(failed(NETWORK))
        .mockResolvedValueOnce(failed({ kind: second }))
      get.mockResolvedValue(answer(from))

      expect(await controller.act(kind, controller.state)).toEqual(failed({ kind: second }))
      await pass(60_000)

      expect(calls[kind]).toHaveBeenCalledTimes(2)
      expect(controller.state).toMatchObject({
        unconfirmed: true,
        action: { kind, failure: { kind: second }, unsure: true },
      })
    })

    it.each(KINDS)('%s_响应丢失_再做时字段不合格：照常说原因', async (kind) => {
      const { from } = CASES[kind]
      start(from)
      const invalid: AdminFailure = { kind: 'validation', errors: [] }
      calls[kind].mockResolvedValueOnce(failed(NETWORK)).mockResolvedValueOnce(failed(invalid))
      get.mockResolvedValue(answer(from))
      await controller.act(kind, controller.state)

      expect(controller.state).toMatchObject({ action: { failure: invalid, unsure: false } })
    })

    it.each<[string, AdminFailure]>([
      ['网络错误', NETWORK],
      ['500', { kind: 'server', status: 500 }],
      ['409', { kind: 'conflict', version: 4, savedAt: '2026-12-27T13:30:00Z', status: 'draft' }],
    ])('发布_响应丢失_再做又得%s且仍没做成：没确认成功，不做第三次', async (_, second) => {
      const { from } = CASES.publish
      start(from)
      publish.mockResolvedValueOnce(failed(NETWORK)).mockResolvedValueOnce(failed(second))

      expect((await controller.act('publish', controller.state)).ok).toBe(false)

      expect(publish).toHaveBeenCalledTimes(2)
      expect(get).toHaveBeenCalledTimes(2)
      expect(controller.state).toMatchObject({
        unconfirmed: true,
        action: { kind: 'publish', unsure: true },
      })
    })

    it.each(KINDS)(
      '%s_响应丢失_读不到时显示「没确认成功，请重试」且下一次保存前先读',
      async (kind) => {
        await lose(kind)
        get.mockResolvedValue(failed(NETWORK))
        controller.edit(written('接着写'))
        await pass(3000)
        expect(get).toHaveBeenCalledTimes(1)
        expect(save).not.toHaveBeenCalled()

        get.mockResolvedValue(answer(CASES[kind].from))
        controller.edit(written('接着写完'))
        await pass(3000)

        expect(save.mock.calls).toEqual([[ID, 3, wrote('接着写完')]])
        expect(get.mock.invocationCallOrder[1]).toBeLessThan(save.mock.invocationCallOrder[0]!)
      },
    )

    it.each(KINDS)('%s_没确认成功后自动保存不补做', async (kind) => {
      await lose(kind)
      get.mockResolvedValue(answer(CASES[kind].from))
      window.dispatchEvent(new Event('online'))
      controller.edit(written('接着写'))
      await pass(60_000)
      controller.edit(written('接着写完'))
      await pass(60_000)

      expect(calls[kind]).toHaveBeenCalledTimes(1)
      expect(save).toHaveBeenCalledTimes(2)
      expect(controller.state).toMatchObject({ phase: 'saved', unconfirmed: false })
      // Still true, and the author has to act on it.
      expect(controller.state.action).toMatchObject({ kind, unsure: true })
    })

    it.each(['publish', 'unpublish'] as const)(
      '%s_没确认成功其实已做成：认出来，新输入接着保存',
      async (kind) => {
        await lose(kind)
        get.mockResolvedValue(answer(CASES[kind].wanted))
        controller.edit(written('接着写'))
        await pass(3000)

        expect(save.mock.calls).toEqual([[ID, 4, wrote('接着写')]])
        expect(controller.state).toMatchObject({
          phase: 'saved',
          unconfirmed: false,
          action: undefined,
        })
      },
    )

    it.each(KINDS)('%s_没确认成功后迟到的请求又到了：再比一次，不误报冲突', async (kind) => {
      const { from, wanted } = CASES[kind]
      await lose(kind)
      get.mockResolvedValueOnce(answer(from)).mockResolvedValueOnce(answer(wanted))
      save.mockResolvedValueOnce(conflict(4))
      controller.edit(written('接着写'))
      await pass(3000)

      expect(save.mock.calls).toEqual([
        [ID, 3, wrote('接着写')],
        [ID, 4, wrote('接着写')],
      ])
      expect(controller.state).toMatchObject({ phase: 'saved', conflict: undefined })
    })

    it.each(KINDS)('%s_没确认成功后内容被别处改过：下一次保存前进冲突', async (kind) => {
      await lose(kind)
      get.mockResolvedValue(answer({ ...CASES[kind].from, ...written('别处写的'), version: 4 }))
      controller.edit(written('接着写'))
      await pass(3000)

      expect(save).not.toHaveBeenCalled()
      expect(controller.state).toMatchObject({
        conflict: { theirs: { bodyMarkdown: '别处写的' } },
        unconfirmed: false,
      })
    })

    it.each(KINDS)('%s_没确认成功后作者再点：先读，没做成才再做', async (kind) => {
      const { from, wanted } = CASES[kind]
      await lose(kind)
      get.mockResolvedValue(answer(from))
      calls[kind].mockResolvedValue(answer(wanted))
      expect(await controller.act(kind, controller.state)).toEqual({ ok: true, data: wanted })
      expect(get).toHaveBeenCalledTimes(1)
      expect(calls[kind]).toHaveBeenCalledTimes(2)
      expect(controller.state).toMatchObject({ unconfirmed: false, action: undefined })
    })

    it.each(KINDS)('%s_没确认成功其实已做成，作者再点：不再发第二次', async (kind) => {
      await lose(kind)
      get.mockResolvedValue(answer(CASES[kind].wanted))

      expect((await controller.act(kind, controller.state)).ok).toBe(true)

      expect(calls[kind]).toHaveBeenCalledTimes(1)
      expect(controller.state.fields).toEqual({
        ...written(CASES[kind].wanted.bodyMarkdown),
        language: 'zh',
      })
    })

    it('发布_没确认成功后再点又读不到：仍是没确认成功，不发布', async () => {
      await lose('publish')
      get.mockResolvedValue(failed(NETWORK))

      expect(await controller.act('publish', controller.state)).toEqual(failed(NETWORK))

      expect(publish).toHaveBeenCalledTimes(1)
      expect(controller.state).toMatchObject({ unconfirmed: true, action: { unsure: true } })
    })

    it('放弃_放弃其实已成功且没有新输入则换成服务器内容', async () => {
      await lose('discard')
      get.mockResolvedValue(answer(CASES.discard.wanted))
      window.dispatchEvent(new Event('online'))
      await pass(0)

      expect(save).not.toHaveBeenCalled()
      expect(controller.state).toMatchObject({
        phase: 'saved',
        dirty: false,
        unconfirmed: false,
        action: undefined,
        fields: written('线上'),
      })
    })

    it('放弃_放弃其实已成功，本机没存的内容没再动过：也换成服务器内容，不存上去', async () => {
      start(CASES.discard.from)
      controller.edit(written('还没存'))
      discard.mockResolvedValue(failed(NETWORK))
      get.mockResolvedValueOnce(failed(NETWORK))
      await controller.act('discard', controller.state)
      await pass(60_000)
      expect(save).not.toHaveBeenCalled()
      get.mockResolvedValue(answer(CASES.discard.wanted))
      await controller.flush()

      expect(save).not.toHaveBeenCalled()
      expect(controller.state).toMatchObject({ dirty: false, fields: written('线上') })
    })

    it('放弃_有新输入则保留并保存', async () => {
      await lose('discard')
      get.mockResolvedValue(answer(CASES.discard.wanted))
      controller.edit(written('新写的'))
      await pass(3000)

      expect(save.mock.calls).toEqual([[ID, 4, wrote('新写的')]])
      expect(controller.state).toMatchObject({ phase: 'saved', fields: written('新写的') })
    })

    it('放弃_没确认成功后别处又更新了文章：不当成放弃成功', async () => {
      await lose('discard')
      get.mockResolvedValue(
        answer({
          ...CASES.discard.wanted,
          ...written('别处更新的'),
          publicUpdatedAt: '2026-12-28T00:00:00Z',
        }),
      )
      controller.edit(written('新写的'))
      await pass(3000)

      expect(save).not.toHaveBeenCalled()
      expect(controller.state.conflict).toBeDefined()
    })

    describe('确认框打开后内容变了', () => {
      const elsewhere = (from: AdminPost) =>
        answer({ ...from, ...written('别处写的'), slug: 'addr-b', version: 5 })

      it.each(KINDS)('%s_确认框打开后读到别处的版本：不做，要再确认', async (kind) => {
        await lose(kind)
        const seen = controller.state
        get.mockResolvedValue(elsewhere(CASES[kind].from))
        window.dispatchEvent(new Event('online'))
        await pass(0)
        expect(controller.state.fields.bodyMarkdown).toBe('别处写的')

        expect(await controller.act(kind, seen)).toMatchObject({ failure: { kind: 'conflict' } })
        await pass(60_000)

        expect(calls[kind]).toHaveBeenCalledTimes(1)
        expect(save).not.toHaveBeenCalled()
        expect(controller.state).toMatchObject({ refreshed: true, dirty: false })
      })

      it.each(KINDS)('%s_点确认时正在读，读到别处的版本：不做，要再确认', async (kind) => {
        await lose(kind)
        const reading = later<Awaited<ReturnType<AdminApi['get']>>>()
        get.mockReturnValueOnce(reading.promise)
        window.dispatchEvent(new Event('online'))
        await pass(0)
        const done = controller.act(kind, controller.state)
        reading.answer(elsewhere(CASES[kind].from))

        expect((await done).ok).toBe(false)
        expect(calls[kind]).toHaveBeenCalledTimes(1)
        expect(controller.state.refreshed).toBe(true)
      })

      it('更新_确认框打开后得知别处已下线：不重新发布，要再确认', async () => {
        const from = post(3, written('内容'), { ...ONLINE, hasUnpublishedChanges: true })
        start(from)
        publish.mockResolvedValueOnce(failed(NETWORK))
        get.mockResolvedValueOnce(failed(NETWORK))
        await controller.act('publish', controller.state)
        const seen = controller.state
        get.mockResolvedValue(answer({ ...from, status: 'unpublished', version: 4 }))
        window.dispatchEvent(new Event('online'))
        await pass(0)

        expect((await controller.act('publish', seen)).ok).toBe(false)
        expect(publish).toHaveBeenCalledTimes(1)
        expect(controller.state.refreshed).toBe(true)
      })

      it('发布_确认框打开后认出已经发布：按成功处理，不再发', async () => {
        await lose('publish')
        const seen = controller.state
        get.mockResolvedValue(answer(CASES.publish.wanted))
        window.dispatchEvent(new Event('online'))
        await pass(0)

        expect((await controller.act('publish', seen)).ok).toBe(true)
        expect(publish).toHaveBeenCalledTimes(1)
        expect(controller.state.refreshed).toBe(false)
      })

      it('放弃_确认框打开后认出已经放弃：按成功处理，不说别处改过', async () => {
        await lose('discard')
        const seen = controller.state
        get.mockResolvedValue(answer(CASES.discard.wanted))
        window.dispatchEvent(new Event('online'))
        await pass(0)

        expect((await controller.act('discard', seen)).ok).toBe(true)
        expect(discard).toHaveBeenCalledTimes(1)
        expect(controller.state).toMatchObject({ refreshed: false, fields: written('线上') })
      })
    })

    describe('放弃没确认成功其实已做成，作者改点别的', () => {
      /** Kept, saved as an unpublished change, and nothing done before the author agrees again. */
      async function expectKept(kind: 'publish' | 'unpublish', mine: string) {
        expect(controller.state).toMatchObject({ refreshed: true, fields: written(mine) })
        await pass(60_000)
        expect(save.mock.calls).toEqual([[ID, 4, wrote(mine)]])
        expect(calls[kind]).not.toHaveBeenCalled()
        // The notice must outlast the save, or the author takes it for done.
        expect(controller.state).toMatchObject({
          phase: 'saved',
          refreshed: true,
          fields: written(mine),
        })
      }

      it.each(['publish', 'unpublish'] as const)('%s_本机内容留着，要再确认', async (kind) => {
        await lose('discard')
        get.mockResolvedValue(answer(CASES.discard.wanted))
        onChange.mockClear()

        expect((await controller.act(kind, controller.state)).ok).toBe(false)

        // Never shown as replaced in between: the backup would go with it.
        for (const [state] of onChange.mock.calls) {
          expect(state).toMatchObject({ fields: written('内容') })
        }
        await expectKept(kind, '内容')
      })

      it.each(['publish', 'unpublish'] as const)(
        '%s_没存过的内容也留着，要再确认',
        async (kind) => {
          start(CASES.discard.from)
          controller.edit(written('还没存'))
          discard.mockResolvedValue(failed(NETWORK))
          get.mockResolvedValueOnce(failed(NETWORK))
          await controller.act('discard', controller.state)
          get.mockResolvedValue(answer(CASES.discard.wanted))

          expect((await controller.act(kind, controller.state)).ok).toBe(false)
          await expectKept(kind, '还没存')
        },
      )

      it.each(['publish', 'unpublish'] as const)(
        '%s_确认框打开后才认出：确认时看到的内容放回来，要再确认',
        async (kind) => {
          await lose('discard')
          const seen = controller.state
          get.mockResolvedValue(answer(CASES.discard.wanted))
          window.dispatchEvent(new Event('online'))
          await pass(0)
          expect(controller.state.fields).toEqual({ ...written('线上'), language: 'zh' })

          expect((await controller.act(kind, seen)).ok).toBe(false)
          await expectKept(kind, '内容')
        },
      )
    })

    it.each(KINDS)('%s_500按先读处理', async (kind) => {
      const { from, wanted } = CASES[kind]
      start(from)
      calls[kind].mockResolvedValue(failed({ kind: 'server', status: 500 }))
      get.mockResolvedValue(answer(wanted))

      expect(await controller.act(kind, controller.state)).toEqual({ ok: true, data: wanted })
      expect(calls[kind]).toHaveBeenCalledTimes(1)
    })

    it.each(KINDS)('%s_503auth_unavailable按可重试且不读', async (kind) => {
      start(CASES[kind].from)
      calls[kind].mockResolvedValue(failed({ kind: 'auth_unavailable' }))
      await controller.act(kind, controller.state)
      await pass(60_000)

      expect(get).not.toHaveBeenCalled()
      expect(calls[kind]).toHaveBeenCalledTimes(1)
      expect(controller.state).toMatchObject({
        unconfirmed: false,
        action: { kind, failure: { kind: 'auth_unavailable' }, unsure: false },
      })
    })

    it.each(KINDS)('%s_403origin_not_allowed不读', async (kind) => {
      start(CASES[kind].from)
      calls[kind].mockResolvedValue(failed({ kind: 'server', status: 403 }))
      await controller.act(kind, controller.state)

      expect(get).not.toHaveBeenCalled()
      expect(controller.state).toMatchObject({ unconfirmed: false, action: { unsure: false } })
    })
  })
})

describe('删除草稿的结果处理', () => {
  const NETWORK: AdminFailure = { kind: 'network' }
  const GONE = { ok: true, data: undefined } as const
  const writes = () =>
    [create, save, publish, unpublish, discard, remove].reduce(
      (count, call) => count + call.mock.calls.length,
      0,
    )

  it('删除草稿_取消排队与定时器且等在途保存后删除', async () => {
    start(post(1, written('')))
    const first = later<Awaited<ReturnType<AdminApi['save']>>>()
    save.mockReturnValueOnce(first.promise)
    remove.mockResolvedValue(GONE)
    controller.edit(written('一'))
    await pass(3000)
    controller.edit(written('一二'))
    await pass(3000)
    controller.edit(written('一二三'))
    const done = controller.remove(controller.state)
    expect(controller.state.deleting).toBe(true)
    await pass(0)
    expect(remove).not.toHaveBeenCalled()
    first.answer({ ok: true, data: post(2, written('一')) })

    expect(await done).toEqual(GONE)
    expect(remove.mock.calls).toEqual([[ID, 2]])
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('删除草稿_成功后推进35秒没有任何写请求，也不再算未保存', async () => {
    start(post(1, written('')))
    remove.mockResolvedValue(GONE)
    controller.edit(written('甲'))
    await controller.remove(controller.state)
    controller.edit(written('甲乙'))
    controller.setComposing(true)
    controller.setComposing(false)
    window.dispatchEvent(new Event('online'))
    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    hidden.mockRestore()
    expect(await controller.flush()).toBe(false)
    expect((await controller.act('publish', controller.state)).ok).toBe(false)
    await pass(35_000)

    expect(writes()).toBe(1)
    expect(controller.state).toMatchObject({ dirty: false, deleting: true })
  })

  it('删除草稿_连点两次只发一次', async () => {
    start(post(1, written('')))
    remove.mockResolvedValue(GONE)
    await Promise.all([controller.remove(controller.state), controller.remove(controller.state)])

    expect(remove).toHaveBeenCalledTimes(1)
  })

  it('版本过期 / 本机没有改动：只刷新，草稿仍在', async () => {
    start(post(1, written('原样')))
    remove.mockResolvedValue(conflict(2))
    get.mockResolvedValue(found(2, written('别处写的')))

    expect((await controller.remove(controller.state)).ok).toBe(false)

    expect(remove).toHaveBeenCalledTimes(1)
    expect(controller.state).toMatchObject({
      deleting: false,
      refreshed: true,
      dirty: false,
      fields: written('别处写的'),
      action: undefined,
    })
  })

  it.each(['确认框打开后', '点确认时'])(
    '版本过期 / %s才读到别处的版本：不删，要再确认',
    async (when) => {
      start(post(3, written('甲')))
      publish.mockResolvedValue(failed(NETWORK))
      get.mockResolvedValueOnce(failed(NETWORK))
      await controller.act('publish', controller.state)
      const seen = controller.state
      const reading = later<Awaited<ReturnType<AdminApi['get']>>>()
      get.mockReturnValueOnce(reading.promise)
      remove.mockResolvedValue(GONE)
      window.dispatchEvent(new Event('online'))
      await pass(0)
      if (when === '确认框打开后') {
        reading.answer(found(5, written('别处写的')))
        await pass(0)
      }
      const done = controller.remove(seen)
      reading.answer(found(5, written('别处写的')))

      expect(await done).toMatchObject({ failure: { kind: 'conflict' } })
      expect(remove).not.toHaveBeenCalled()
      expect(controller.state).toMatchObject({
        refreshed: true,
        deleting: false,
        fields: written('别处写的'),
      })
    },
  )

  it('版本过期 / 本机有改动：显示两份，不自动保存', async () => {
    start(post(1, written('原样')))
    remove.mockResolvedValue(conflict(2))
    get.mockResolvedValue(found(2, written('别处写的')))
    controller.edit(written('本机'))
    await controller.remove(controller.state)
    await pass(60_000)

    expect(save).not.toHaveBeenCalled()
    expect(controller.state).toMatchObject({
      deleting: false,
      fields: written('本机'),
      conflict: { theirs: { version: 2 } },
      action: { kind: 'remove', failure: { kind: 'conflict' } },
    })
  })

  it('版本过期 / 读不到别处的版本：下一次写之前先读', async () => {
    start(post(1, written('原样')))
    remove.mockResolvedValue(conflict(2))
    get.mockResolvedValueOnce(failed(NETWORK))
    await controller.remove(controller.state)
    get.mockResolvedValue(found(2, written('别处写的')))
    controller.edit(written('本机'))
    await pass(3000)

    expect(save).not.toHaveBeenCalled()
    expect(controller.state.conflict).toBeDefined()
  })

  it('版本过期 / 恢复的旧备份而服务器已更新：不删没看过的别处内容', async () => {
    start(post(5, written('别处写的')))
    controller.restore({
      ...written('旧备份'),
      baseVersion: 3,
      changedAt: '2026-12-27T13:00:00.000Z',
    })
    await controller.remove(controller.state)

    expect(remove).not.toHaveBeenCalled()
    expect(controller.state).toMatchObject({
      fields: written('旧备份'),
      conflict: { theirs: { version: 5 } },
    })
  })

  it('已在别处发布 / 刷新状态，没存的内容留着并接着自动保存', async () => {
    start(post(1, written('原样')))
    remove.mockResolvedValue(failed({ kind: 'not_draft' }))
    get.mockResolvedValue({ ok: true, data: post(2, written('原样'), { status: 'published' }) })
    controller.edit(written('本机'))
    await controller.remove(controller.state)

    expect(controller.state).toMatchObject({
      deleting: false,
      fields: written('本机'),
      post: { status: 'published' },
      conflict: undefined,
      action: { kind: 'remove', failure: { kind: 'not_draft' }, unsure: false },
    })
    await pass(3000)
    expect(save.mock.calls).toEqual([[ID, 2, wrote('本机')]])
  })

  it('已在别处发布 / 那边还改了内容：本机没有改动时一起换掉', async () => {
    start(post(1, written('原样')))
    remove.mockResolvedValue(failed({ kind: 'not_draft' }))
    get.mockResolvedValue({ ok: true, data: post(3, written('别处'), { status: 'published' }) })
    await controller.remove(controller.state)

    expect(controller.state).toMatchObject({
      fields: written('别处'),
      post: { status: 'published' },
      action: { failure: { kind: 'not_draft' } },
    })
  })

  it.each<AdminFailure>([NETWORK, { kind: 'server', status: 500 }])(
    '删除请求网络失败后重试 / $kind：下一次操作前不自动保存，再删得到成功',
    async (failure) => {
      start(post(1, written('')))
      remove.mockResolvedValueOnce(failed(failure)).mockResolvedValue(GONE)
      controller.edit(written('甲'))
      await controller.remove(controller.state)
      expect(controller.state).toMatchObject({
        deleting: false,
        dirty: true,
        action: { kind: 'remove', unsure: true },
      })
      window.dispatchEvent(new Event('online'))
      const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
      document.dispatchEvent(new Event('visibilitychange'))
      hidden.mockRestore()
      controller.setComposing(true)
      controller.setComposing(false)
      await pass(60_000)
      expect(writes()).toBe(1)

      expect(await controller.remove(controller.state)).toEqual(GONE)
      expect(remove.mock.calls).toEqual([
        [ID, 1],
        [ID, 1],
      ])
    },
  )

  it.each(['改动', '点保存'])('删除请求网络失败后重试 / %s之后恢复保存', async (how) => {
    start(post(1, written('')))
    remove.mockResolvedValueOnce(failed(NETWORK))
    controller.edit(written('甲'))
    await controller.remove(controller.state)
    if (how === '改动') controller.edit(written('甲乙'))
    else void controller.flush()
    await pass(3000)

    expect(save).toHaveBeenCalledTimes(1)
  })

  it('删除草稿_之前的保存没有回音其实已存上：用新版本号删', async () => {
    start(post(1, written('')))
    save.mockResolvedValueOnce(failed(NETWORK))
    remove.mockResolvedValue(GONE)
    controller.edit(written('甲'))
    await pass(3000)
    get.mockResolvedValue(found(2, written('甲')))
    await controller.remove(controller.state)

    expect(remove.mock.calls).toEqual([[ID, 2]])
  })

  it('删除草稿_没回音的保存在读过之后才到：再比一次，用新版本号删', async () => {
    start(post(1, written('')))
    save.mockResolvedValueOnce(failed(NETWORK))
    remove.mockResolvedValueOnce(conflict(2)).mockResolvedValue(GONE)
    controller.edit(written('甲'))
    await pass(3000)
    get.mockResolvedValueOnce(found(1, written(''))).mockResolvedValueOnce(found(2, written('甲')))

    expect(await controller.remove(controller.state)).toEqual(GONE)
    expect(remove.mock.calls).toEqual([
      [ID, 1],
      [ID, 2],
    ])
  })

  it('删除请求网络失败后重试 / 之前的保存也没回音：再确认时已经不在，按删掉处理', async () => {
    start(post(1, written('')))
    save.mockResolvedValueOnce(failed(NETWORK))
    remove.mockResolvedValueOnce(failed(NETWORK))
    controller.edit(written('甲'))
    await pass(3000)
    await controller.remove(controller.state)
    get.mockResolvedValue(failed({ kind: 'not_found' }))

    expect(await controller.remove(controller.state)).toEqual(GONE)
    await pass(60_000)
    expect(remove).toHaveBeenCalledTimes(1)
    expect(writes()).toBe(2)
    expect(controller.state).toMatchObject({ gone: false, dirty: false, action: undefined })
  })

  it.each(['not_found', 'deleted'] as const)(
    '删除请求网络失败后重试 / 再删得 %s：按删掉处理',
    async (kind) => {
      start(post(1, written('')))
      remove.mockResolvedValueOnce(failed(NETWORK)).mockResolvedValue(failed({ kind }))
      controller.edit(written('甲'))
      await controller.remove(controller.state)

      expect(await controller.remove(controller.state)).toEqual(GONE)
      expect(controller.state).toMatchObject({ gone: false, dirty: false })
    },
  )

  it('删除草稿_本页没发过删除而别处删掉了：仍说已删除', async () => {
    start(post(1, written('')))
    save.mockResolvedValueOnce(failed(NETWORK))
    controller.edit(written('甲'))
    await pass(3000)
    get.mockResolvedValue(failed({ kind: 'not_found' }))

    expect(await controller.remove(controller.state)).toEqual(failed({ kind: 'not_found' }))
    expect(remove).not.toHaveBeenCalled()
    expect(controller.state).toMatchObject({ gone: true, dirty: true, fields: written('甲') })
  })

  it('删除草稿_另存出的新草稿没发过删除：别处删掉了仍说已删除', async () => {
    start(post(1, written('')))
    remove.mockResolvedValueOnce(failed(NETWORK)).mockResolvedValue(failed({ kind: 'not_found' }))
    save.mockResolvedValue(failed({ kind: 'not_found' }))
    await controller.remove(controller.state)
    controller.edit(written('甲'))
    await pass(3000)
    expect(await controller.saveAsNew()).toBe(true)

    expect((await controller.remove(controller.state)).ok).toBe(false)
    expect(controller.state).toMatchObject({ gone: true, dirty: true })
  })

  it('删除草稿_需要登录：说明原因，不接着自动保存', async () => {
    start(post(1, written('')))
    remove.mockResolvedValue(failed({ kind: 'login_required' }))
    controller.edit(written('甲'))
    await controller.remove(controller.state)
    await pass(60_000)

    expect(save).not.toHaveBeenCalled()
    expect(controller.state).toMatchObject({
      deleting: false,
      dirty: true,
      action: { kind: 'remove', failure: { kind: 'login_required' }, unsure: false },
    })
  })
})

describe('正在编辑的草稿已被删除', () => {
  const NETWORK: AdminFailure = { kind: 'network' }

  /** Another device deleted the post; this one learns so when it saves 甲. */
  async function lose() {
    start(post(1, written('原样')))
    save.mockResolvedValue(failed({ kind: 'not_found' }))
    controller.edit(written('甲'))
    await pass(3000)
    expect(controller.state).toMatchObject({ gone: true, dirty: true, fields: written('甲') })
  }

  it('正在编辑的草稿已被删除 / 保存得知：停自动保存，不自动重建', async () => {
    await lose()
    controller.edit(written('甲乙'))
    window.dispatchEvent(new Event('online'))
    expect(await controller.flush()).toBe(false)
    expect((await controller.act('publish', controller.state)).ok).toBe(false)
    expect((await controller.remove(controller.state)).ok).toBe(false)
    await pass(60_000)

    expect(save).toHaveBeenCalledTimes(1)
    for (const call of [create, publish, remove]) expect(call).not.toHaveBeenCalled()
    expect(controller.state).toMatchObject({ gone: true, fields: written('甲乙') })
  })

  it('正在编辑的草稿已被删除 / 改回原样也仍算未保存：服务器上已经没有了', async () => {
    await lose()
    controller.edit(written('原样'))

    expect(controller.state.dirty).toBe(true)
  })

  it('正在编辑的草稿已被删除 / 新建得 deleted', async () => {
    start(null)
    create.mockResolvedValue(failed({ kind: 'deleted' }))
    controller.edit(written('甲'))
    await pass(60_000)

    expect(create).toHaveBeenCalledTimes(1)
    expect(controller.state).toMatchObject({ gone: true, dirty: true })
  })

  it('正在编辑的草稿已被删除 / 发布得 not_found：本来已保存的内容也变成未保存', async () => {
    start(post(1, written('甲')))
    publish.mockResolvedValue(failed({ kind: 'not_found' }))
    await controller.act('publish', controller.state)

    expect(controller.state).toMatchObject({ gone: true, dirty: true, action: undefined })
  })

  it('正在编辑的草稿已被删除 / 发布没有回音后读到 not_found', async () => {
    start(post(1, written('甲')))
    publish.mockResolvedValue(failed(NETWORK))
    get.mockResolvedValue(failed({ kind: 'not_found' }))
    await controller.act('publish', controller.state)

    expect(publish).toHaveBeenCalledTimes(1)
    expect(controller.state).toMatchObject({ gone: true, unconfirmed: false, action: undefined })
  })

  it('另一台设备删掉后另存 / 用新编号建一篇，之后自动保存恢复', async () => {
    await lose()
    controller.edit(written('甲乙'))

    expect(await controller.saveAsNew()).toBe(true)

    expect(create.mock.calls).toEqual([[NEXT_ID, wrote('甲乙')]])
    expect(onIdChange.mock.calls).toEqual([[ID, NEXT_ID]])
    expect(controller.state).toMatchObject({
      phase: 'saved',
      gone: false,
      dirty: false,
      failure: undefined,
      post: { version: 1 },
    })
    save.mockResolvedValue(found(2, written('甲乙丙')))
    controller.edit(written('甲乙丙'))
    await pass(3000)
    expect(save).toHaveBeenLastCalledWith(NEXT_ID, 1, wrote('甲乙丙'))
  })

  it('草稿数量上限 / 另存为新稿到达上限：两个选项还在，不自己重发', async () => {
    await lose()
    create.mockResolvedValue(failed({ kind: 'draft_limit', limit: 100 }))

    expect(await controller.saveAsNew()).toBe(false)
    window.dispatchEvent(new Event('online'))
    await pass(60_000)

    expect(create).toHaveBeenCalledTimes(1)
    expect(onIdChange).not.toHaveBeenCalled()
    expect(controller.state).toMatchObject({
      gone: true,
      dirty: true,
      phase: 'failed',
      fields: written('甲'),
      failure: { kind: 'draft_limit', limit: 100 },
    })
  })

  it('另一台设备删掉后另存 / 失败时两个选项还在，再点用同一个新编号', async () => {
    await lose()
    create.mockResolvedValueOnce(failed(NETWORK))
    newId.mockReturnValueOnce(NEXT_ID).mockReturnValue('00000000-0000-4000-8000-000000000003')

    expect(await controller.saveAsNew()).toBe(false)
    expect(onIdChange).not.toHaveBeenCalled()
    expect(controller.state).toMatchObject({ gone: true, phase: 'failed', failure: NETWORK })
    window.dispatchEvent(new Event('online'))
    await pass(60_000)
    expect(create).toHaveBeenCalledTimes(1)

    // The first attempt got through after all, and the author wrote on since.
    create.mockResolvedValueOnce(existing(1, written('甲')))
    controller.edit(written('甲乙'))
    expect(await controller.saveAsNew()).toBe(true)
    expect(create.mock.calls.map(([id]) => id)).toEqual([NEXT_ID, NEXT_ID])
    save.mockResolvedValue(found(2, written('甲乙')))
    await pass(3000)
    expect(save).toHaveBeenLastCalledWith(NEXT_ID, 1, wrote('甲乙'))
  })

  it('另一台设备删掉后另存 / 新编号被占用：再点换一个', async () => {
    await lose()
    newId.mockReturnValueOnce(NEXT_ID).mockReturnValue('00000000-0000-4000-8000-000000000003')
    create.mockResolvedValueOnce(failed({ kind: 'id_in_use' }))
    await controller.saveAsNew()
    await controller.saveAsNew()

    expect(create.mock.calls.map(([id]) => id)).toEqual([
      NEXT_ID,
      '00000000-0000-4000-8000-000000000003',
    ])
  })

  it('另一台设备删掉后另存 / 连点两次只建一篇，途中新输入的随后保存', async () => {
    await lose()
    const reply = later<Awaited<ReturnType<AdminApi['create']>>>()
    create.mockReturnValueOnce(reply.promise)
    const both = Promise.all([controller.saveAsNew(), controller.saveAsNew()])
    await pass(0)
    expect(controller.state.phase).toBe('saving')
    controller.edit(written('甲乙'))
    reply.answer(created(written('甲')))
    expect(await both).toEqual([true, true])
    save.mockResolvedValue(found(2, written('甲乙')))
    await pass(3000)

    expect(create).toHaveBeenCalledTimes(1)
    expect(save).toHaveBeenLastCalledWith(NEXT_ID, 1, wrote('甲乙'))
  })

  it('另一台设备删掉后另存 / 途中离开了页面：不再改地址', async () => {
    await lose()
    const reply = later<Awaited<ReturnType<AdminApi['create']>>>()
    create.mockReturnValueOnce(reply.promise)
    const done = controller.saveAsNew()
    await pass(0)
    controller.dispose()
    reply.answer(created(written('甲')))

    expect(await done).toBe(false)
    expect(onIdChange).not.toHaveBeenCalled()
  })

  it('正在编辑的草稿已被删除 / 另存没收到回音后清空：不另存空的，写了再用同一个编号存上', async () => {
    await lose()
    create.mockResolvedValueOnce(failed({ kind: 'server', status: 500 }))
    expect(await controller.saveAsNew()).toBe(false)
    const [first] = create.mock.calls.at(-1)!
    create.mockClear()
    controller.edit(BLANK)
    expect(await controller.saveAsNew()).toBe(false)
    expect(create).not.toHaveBeenCalled()

    controller.edit(written('重写的'))
    create.mockResolvedValueOnce(existing(1, written('甲')))
    expect(await controller.saveAsNew()).toBe(true)
    await pass(3000)
    expect(create.mock.calls.map(([id]) => id)).toEqual([first])
    expect(save).toHaveBeenLastCalledWith(first, 1, wrote('重写的'))
  })

  it('正在编辑的草稿已被删除 / 没被删除时另存不起作用', async () => {
    start(post(1, written('甲')))

    expect(await controller.saveAsNew()).toBe(false)
    expect(create).not.toHaveBeenCalled()
  })

  it('丢弃 / 之后不再算未保存，也不发请求', async () => {
    await lose()
    controller.abandon()
    window.dispatchEvent(new Event('online'))
    await pass(60_000)

    expect(controller.state.dirty).toBe(false)
    expect(save).toHaveBeenCalledTimes(1)
    expect(create).not.toHaveBeenCalled()
  })
})

describe('标签随发布生效', () => {
  const tagged = (body: string, ...tags: string[]): PostFields => ({ ...written(body), tags })

  /** Behaves as the API does: omitted tags stay, and the same content again succeeds. */
  function serve(from: AdminPost) {
    let held = from
    start(from)
    get.mockImplementation(async () => ({ ok: true, data: held }))
    const write: AdminApi['save'] = async (_, version, fields) => {
      const differs = Object.entries(fields).some(
        ([name, value]) => JSON.stringify(held[name as keyof AdminPost]) !== JSON.stringify(value),
      )
      if (differs) {
        if (version !== held.version) return conflict(held.version)
        held = { ...held, ...fields, version: version + 1 }
      }
      return { ok: true, data: held }
    }
    save.mockImplementation(write)
    return {
      write,
      elsewhere(fields: PostFields) {
        held = { ...held, ...fields, version: held.version + 1 }
      },
      tags: () => held.tags,
    }
  }

  const sent = () => save.mock.calls.map(([, , fields]) => fields)

  it('标签随发布生效 / 只改标签即未保存，保存时带上标签', async () => {
    serve(post(1, tagged('文', '旧')))
    controller.edit(tagged('文', '新'))
    expect(controller.state).toMatchObject({ phase: 'unsaved', dirty: true })
    await pass(3000)

    expect(sent()).toEqual([tagged('文', '新')])
    expect(controller.state).toMatchObject({ phase: 'saved', dirty: false })
  })

  it('标签随发布生效 / 比较标签内容而不是数组本身', async () => {
    serve(post(1, tagged('文', '甲')))
    controller.edit(tagged('文', '甲'))
    await pass(60_000)

    expect(controller.state.dirty).toBe(false)
    expect(save).not.toHaveBeenCalled()
  })

  it('标签随发布生效 / 没改过标签的保存不带 tags', async () => {
    const server = serve(post(1, tagged('文', '甲')))
    controller.edit(tagged('改过', '甲'))
    await pass(3000)

    expect(Object.keys(sent()[0]!)).not.toContain('tags')
    expect(server.tags()).toEqual(['甲'])
    expect(controller.state).toMatchObject({ phase: 'saved', dirty: false })
  })

  it('编辑页的新建与载入 / 只有标签的新文章会创建', async () => {
    start(null)
    controller.edit(tagged('', '甲'))
    await pass(3000)

    expect(create.mock.calls).toEqual([[ID, tagged('', '甲')]])
    expect(controller.state).toMatchObject({ phase: 'saved', dirty: false })
  })

  it('编辑页的新建与载入 / 没有标签的新建不带 tags', async () => {
    start(null)
    create.mockImplementation(async (_, fields) => created({ ...written(''), ...fields }))
    controller.edit(written('文'))
    await pass(3000)

    expect(Object.keys(create.mock.calls[0]![1])).not.toContain('tags')
    expect(controller.state).toMatchObject({ phase: 'saved', dirty: false })
  })

  it('标签随发布生效 / 旧接口的回应没有 tags，不算冲突，也不一直未保存', async () => {
    const old = post(1, written('旧'))
    delete old.tags
    serve(old)
    controller.edit(written('新'))
    await pass(3000)

    expect(Object.keys(sent()[0]!)).not.toContain('tags')
    expect(controller.state).toMatchObject({ phase: 'saved', dirty: false })
    expect(controller.state.conflict).toBeUndefined()
    const published = { ...post(3, written('新'), { status: 'published' }) }
    delete published.tags
    publish.mockResolvedValue({ ok: true, data: published })
    const result = await controller.act('publish', controller.state)

    expect(result.ok).toBe(true)
    expect(controller.state).toMatchObject({ dirty: false, shown: 'published' })
  })

  it('标签随发布生效 / 旧接口拒收 tags 时内容还在，之后仍带着标签发', async () => {
    serve(post(1, written('文')))
    save.mockResolvedValue(
      failed({
        kind: 'validation',
        errors: [{ field: 'tags', code: 'invalid', message: '不认识' }],
      }),
    )
    controller.edit(tagged('文', '甲'))
    await pass(3000)

    expect(controller.state).toMatchObject({
      phase: 'failed',
      dirty: true,
      fields: tagged('文', '甲'),
    })
    expect(save).toHaveBeenCalledTimes(1)
    await controller.flush()
    expect(sent()[1]).toEqual(tagged('文', '甲'))
  })

  it('两台设备改标签 / 别处先改了标签：出现冲突，服务器不变', async () => {
    const server = serve(post(1, written('文')))
    server.elsewhere(tagged('文', '甲'))
    controller.edit(tagged('文', '乙'))
    await pass(3000)

    expect(controller.state.conflict?.theirs.tags).toEqual(['甲'])
    expect(controller.state.fields.tags).toEqual(['乙'])
    expect(server.tags()).toEqual(['甲'])
  })

  it('两台设备改标签 / 不带 tags 的保存回应出别处的标签：按冲突处理，不静默盖掉', async () => {
    const server = serve(post(1, written('旧')))
    server.elsewhere(tagged('新', '甲'))
    controller.edit(written('新'))
    await pass(3000)

    expect(controller.state.conflict?.theirs.tags).toEqual(['甲'])
    expect(controller.state.dirty).toBe(true)
    controller.edit(written('新的'))
    await pass(60_000)
    expect(save).toHaveBeenCalledTimes(1)
    expect(server.tags()).toEqual(['甲'])

    // Chosen by the author, so what is here goes over it, tags included.
    await controller.resolveMine()
    expect(server.tags()).toEqual([])
  })

  it('两台设备改标签 / 带标签的保存没收到回音后改回原标签：仍带上标签', async () => {
    const server = serve(post(1, written('文')))
    save.mockResolvedValueOnce(failed({ kind: 'network' }))
    controller.edit(tagged('文', '甲'))
    await pass(3000)
    controller.edit(written('文改'))
    await pass(3000)

    expect(sent()[1]).toEqual(written('文改'))
    expect(server.tags()).toEqual([])
  })

  it('两台设备改标签 / 不带标签的保存没收到回音，之后仍不带 tags', async () => {
    serve(post(1, written('文')))
    save.mockResolvedValueOnce(failed({ kind: 'network' }))
    controller.edit(written('文一'))
    await pass(3000)
    controller.edit(written('文二'))
    await pass(3000)

    expect(Object.keys(sent()[1]!)).not.toContain('tags')
    expect(controller.state.phase).toBe('saved')
  })

  it('标签随发布生效 / 发布被拒的标签原因，改回同样的标签后仍算数', async () => {
    serve(post(1, tagged('文', '甲'), { status: 'published' }))
    const errors = [{ field: 'tags', code: 'too_long', message: '太长' }]
    publish.mockResolvedValue(failed({ kind: 'validation', errors }))
    await controller.act('publish', controller.state)
    controller.edit(tagged('文', '乙'))
    controller.edit(tagged('文', '甲'))

    expect(actionErrors(controller.state)).toEqual(errors)
  })

  it('正在编辑的草稿已被删除 / 只有标签也能另存，带上标签', async () => {
    serve(post(1, tagged('', '甲')))
    save.mockResolvedValueOnce(failed({ kind: 'deleted' }))
    controller.edit(tagged('', '乙'))
    await pass(3000)
    await controller.saveAsNew()

    expect(create.mock.calls).toEqual([[NEXT_ID, tagged('', '乙')]])
  })
})

describe('新旧接口混着的一次编辑', () => {
  const tagged = (body: string, ...tags: string[]): PostFields => ({ ...written(body), tags })
  const stripped = (held: AdminPost) => {
    const answer = { ...held }
    delete answer.tags
    return answer
  }
  const lost = failed({ kind: 'network' })

  /**
   * One post behind two APIs, switched at will: the old one reports no `tags` and refuses them.
   * `null` is a post not created yet.
   */
  function rollout(from: AdminPost | null, opened: 'old' | 'new') {
    let held = from
    let api = opened
    let losing = false
    const answer = () => (api === 'old' ? stripped(held!) : held!)
    const refused = (fields: object) => api === 'old' && 'tags' in fields
    const refusal = () => failed({ kind: 'validation', errors: [] })
    /** Applies what was sent, then answers, unless this answer is to be lost. */
    const reply = <T>(result: T) => {
      if (!losing) return result
      losing = false
      return lost
    }
    start(from && (opened === 'old' ? stripped(from) : from))
    get.mockImplementation(async () =>
      held ? { ok: true, data: answer() } : failed({ kind: 'not_found' }),
    )
    create.mockImplementation(async (_, fields) => {
      if (refused(fields)) return refusal()
      const existing = held !== null
      held ??= post(1, { ...written(''), ...fields })
      return reply({ ok: true, data: { ...answer(), existing } } as const)
    })
    save.mockImplementation(async (_, version, fields) => {
      if (refused(fields)) return refusal()
      const differs = Object.entries(fields).some(
        ([name, value]) => JSON.stringify(held![name as keyof AdminPost]) !== JSON.stringify(value),
      )
      if (differs) {
        if (version !== held!.version) return conflict(held!.version)
        held = { ...held!, ...fields, version: version + 1 }
      }
      return reply({ ok: true, data: answer() } as const)
    })
    discard.mockImplementation(async (_, version) => {
      if (version !== held!.version) return conflict(held!.version)
      held = { ...held!, version: version + 1 }
      return { ok: true, data: answer() }
    })
    publish.mockImplementation(async (_, version) => {
      if (version !== held!.version) return conflict(held!.version)
      held = { ...held!, status: 'published', version: version + 1 }
      return reply({ ok: true, data: answer() } as const)
    })
    return {
      use(next: 'old' | 'new') {
        api = next
      },
      loseNext() {
        losing = true
      },
      elsewhere(fields: PostFields) {
        held = { ...held!, ...fields, version: held!.version + 1 }
      },
      held: () => held!,
    }
  }

  const sent = () => save.mock.calls.map(([, , fields]) => fields)

  async function type(fields: PostFields) {
    controller.edit(fields)
    await pass(3000)
  }

  it('C1 旧接口回应过保存之后，删掉标签照样存上', async () => {
    const server = rollout(post(1, tagged('文', '甲')), 'new')
    server.use('old')
    await type(tagged('改', '甲'))
    server.use('new')
    await type(tagged('改'))

    expect(server.held().tags).toEqual([])
    expect(controller.state).toMatchObject({ dirty: false })
  })

  it('I1 旧接口回应过保存之后，只改正文仍不带 tags', async () => {
    const server = rollout(post(1, tagged('文', '甲')), 'new')
    server.use('old')
    await type(tagged('改', '甲'))
    await type(tagged('再改', '甲'))

    expect(sent().filter((fields) => 'tags' in fields)).toEqual([])
    expect(server.held()).toMatchObject({ bodyMarkdown: '再改', tags: ['甲'] })
    expect(controller.state).toMatchObject({ phase: 'saved', dirty: false })
  })

  it('I2 保存没回音、回读来自旧接口：认得出是自己的，之后标签照样存上', async () => {
    const server = rollout(post(1, tagged('文')), 'new')
    server.loseNext()
    await type(tagged('改', '甲'))
    server.use('old')
    await controller.flush()

    expect(controller.state.conflict).toBeUndefined()
    server.use('new')
    await controller.flush()
    expect(server.held().tags).toEqual(['甲'])
    expect(controller.state).toMatchObject({ phase: 'saved', dirty: false })
  })

  it('I2 新建没回音、旧接口回应已建过：认得出是自己的，删掉的标签不丢', async () => {
    const server = rollout(null, 'new')
    server.loseNext()
    await type(tagged('文', '甲'))
    server.use('old')
    await type(tagged('改'))

    expect(controller.state.conflict).toBeUndefined()
    server.use('new')
    await controller.flush()
    expect(server.held()).toMatchObject({ bodyMarkdown: '改', tags: [] })
    expect(controller.state).toMatchObject({ phase: 'saved', dirty: false })
  })

  it('I3 旧接口回应过保存之后发布，不说别处改过', async () => {
    const server = rollout(post(1, tagged('文', '甲')), 'new')
    server.use('old')
    await type(tagged('改', '甲'))
    const result = await controller.act('publish', controller.state)

    expect(result.ok).toBe(true)
    expect(controller.state).toMatchObject({ refreshed: false, shown: 'published' })
  })

  it('C2 从旧接口打开后加标签，服务器另有标签：进冲突，不盖掉', async () => {
    const server = rollout(post(1, tagged('文', '原')), 'old')
    server.use('new')
    await type(tagged('文', '新'))

    expect(save).not.toHaveBeenCalled()
    expect(controller.state.conflict?.theirs.tags).toEqual(['原'])
    expect(controller.state.fields.tags).toEqual(['新'])
    expect(server.held().tags).toEqual(['原'])
  })

  it('C2 从旧接口打开后加了又删，回应带出标签：进冲突，不清掉', async () => {
    const server = rollout(post(1, tagged('文', '原')), 'old')
    server.use('new')
    controller.edit(tagged('文', '新'))
    await type(tagged('改'))

    expect(controller.state.conflict?.theirs.tags).toEqual(['原'])
    await type(tagged('再改'))
    expect(server.held().tags).toEqual(['原'])
  })

  it('C2 回读仍是旧接口：不发送，内容还在，新接口回来后进冲突', async () => {
    const server = rollout(post(1, tagged('文', '原')), 'old')
    await type(tagged('文', '新'))

    expect(save).not.toHaveBeenCalled()
    expect(controller.state).toMatchObject({
      phase: 'failed',
      dirty: true,
      fields: tagged('文', '新'),
      failure: { kind: 'server', status: 503 },
    })
    server.use('new')
    await controller.flush()
    expect(controller.state.conflict?.theirs.tags).toEqual(['原'])
    expect(server.held().tags).toEqual(['原'])
  })

  it('C3 从旧接口打开、没动标签：回应带出的标签直接进页面，不进冲突', async () => {
    const server = rollout(post(1, tagged('文', '原')), 'old')
    expect(controller.state.tagsUnknown).toBe(true)
    server.use('new')
    await type(tagged('改'))

    expect(controller.state.conflict).toBeUndefined()
    expect(controller.state).toMatchObject({ dirty: false, tagsUnknown: false })
    expect(controller.state.fields.tags).toEqual(['原'])
    expect(server.held()).toMatchObject({ bodyMarkdown: '改', tags: ['原'] })
  })

  it('C3 从旧接口打开后遇到冲突，选本机内容不清掉没见过的标签', async () => {
    const server = rollout(post(1, tagged('文')), 'old')
    server.elsewhere(tagged('别处', '原'))
    server.use('new')
    await type(tagged('改'))
    expect(controller.state.conflict?.theirs.tags).toEqual(['原'])
    await controller.resolveMine()

    expect(server.held()).toMatchObject({ bodyMarkdown: '改', tags: ['原'] })
    expect(controller.state).toMatchObject({ phase: 'saved', dirty: false })
  })

  /** What this page keeps on the device when it goes away now. */
  function kept() {
    localStorage.clear()
    const keeper = keepBackup({ id: ID, read: () => controller.state, onAvailable: vi.fn() })
    keeper.changed()
    window.dispatchEvent(new Event('pagehide'))
    keeper.close()
    return listBackups()[0]!.data
  }

  /** The page is closed and the post opened again, over the new API, and the backup restored. */
  async function reopenAndRestore(server: AdminPost, data: Backup) {
    controller.dispose()
    save.mockClear()
    rollout(server, 'new')
    controller.restore(data)
    await pass(3000)
  }

  it.each([
    ['加了标签', [tagged('文', '乙')], ['乙']],
    ['加了又删', [tagged('文', '乙'), tagged('改')], []],
  ])('N1 没见过标签时%s的备份，恢复后进冲突而不是盖掉', async (_, edits, mine) => {
    const server = post(1, tagged('文', '甲'))
    rollout(server, 'old')
    edits.forEach((fields) => controller.edit(fields))
    const data = kept()
    expect(data).toMatchObject({ tags: mine, baseVersion: 0 })
    await reopenAndRestore(server, data)

    expect(save).not.toHaveBeenCalled()
    expect(controller.state.conflict?.theirs.tags).toEqual(['甲'])
    expect(controller.state.fields.tags).toEqual(mine)
  })

  it('N1 这样的备份与服务器相同：恢复后不进冲突，接着能保存', async () => {
    rollout(post(1, tagged('文', '原')), 'old')
    controller.edit(tagged('改', '乙'))
    await reopenAndRestore(post(2, tagged('改', '乙')), kept())

    expect(controller.state).toMatchObject({ dirty: false, baseVersion: 2 })
    expect(controller.state.conflict).toBeUndefined()
    await type(tagged('再改', '乙'))
    expect(controller.state).toMatchObject({ phase: 'saved', dirty: false, baseVersion: 3 })
  })

  it('N2 别处改了标签后旧接口回应冲突，选本机内容不把旧标签盖上去', async () => {
    const server = rollout(post(1, tagged('文', '甲')), 'new')
    server.elsewhere(tagged('别处', '乙'))
    server.use('old')
    await type(tagged('改', '甲'))
    server.use('new')
    await controller.resolveMine()

    expect(server.held()).toMatchObject({ bodyMarkdown: '改', tags: ['乙'] })
    expect(controller.state.conflict).toBeUndefined()
    expect(controller.state.fields.tags).toEqual(['乙'])
  })

  it('N2 标签没法确认时改标签：回读仍旧则不发，新接口回来后进冲突', async () => {
    const server = rollout(post(1, tagged('文', '甲')), 'new')
    server.elsewhere(tagged('别处', '乙'))
    server.use('old')
    await type(tagged('改', '甲'))
    await controller.resolveMine()
    save.mockClear()
    await type(tagged('改', '甲', '丙'))

    expect(save).not.toHaveBeenCalled()
    server.use('new')
    await controller.flush()
    expect(controller.state.conflict?.theirs.tags).toEqual(['乙'])
    expect(server.held().tags).toEqual(['乙'])
  })

  it('N3 带标签的新建没成后全部清空：不再算未保存', async () => {
    rollout(null, 'new')
    create.mockResolvedValueOnce(lost)
    await type(tagged('文', '甲'))
    await type(tagged(''))

    expect(controller.state.dirty).toBe(false)
  })

  it('N4 放弃修改成功后，之前记下的别处标签不再引出冲突', async () => {
    const server = rollout(post(1, tagged('文', '原'), { status: 'published' }), 'old')
    controller.edit(tagged('文', '新'))
    server.use('new')
    const result = await controller.act('discard', controller.state)
    expect(result.ok).toBe(true)
    await type({ ...controller.state.fields, bodyMarkdown: '改' })

    expect(controller.state.conflict).toBeUndefined()
    expect(controller.state).toMatchObject({ phase: 'saved', dirty: false })
    expect(server.held()).toMatchObject({ bodyMarkdown: '改', tags: ['原'] })
  })

  it('N5 标签还没了结时别处改过：进冲突，不当成没有未保存的内容', async () => {
    const server = rollout(post(1, tagged('文')), 'new')
    server.loseNext()
    await type(tagged('改', '甲'))
    server.use('old')
    await type(tagged('改'))
    server.elsewhere(tagged('别处', '甲'))
    await controller.flush()

    expect(controller.state.conflict).toBeDefined()
    expect(controller.state.fields).toEqual(tagged('改'))
  })

  it('M1 发布途中加标签，回应带出别处的标签：之后仍进冲突，不盖掉', async () => {
    const server = rollout(post(1, tagged('文', '原')), 'old')
    server.use('new')
    const answer = later<Awaited<ReturnType<AdminApi['publish']>>>()
    publish.mockReturnValueOnce(answer.promise)
    const publishing = controller.act('publish', controller.state)
    await pass(0)
    controller.edit(tagged('文', '新'))
    answer.answer({
      ok: true,
      data: post(2, tagged('文', '原'), { status: 'published' }),
    })
    await publishing
    await pass(3000)

    expect(save).not.toHaveBeenCalled()
    expect(controller.state.conflict?.theirs.tags).toEqual(['原'])
  })

  it('M2 没见过标签引出冲突时关掉页面，恢复后仍进冲突', async () => {
    const server = post(1, tagged('文', '原'))
    const fake = rollout(server, 'old')
    fake.use('new')
    await type(tagged('文', '新'))
    expect(controller.state.conflict).toBeDefined()
    const data = kept()
    expect(data).toMatchObject({ tags: ['新'], baseVersion: 0 })
    await reopenAndRestore(server, data)

    expect(save).not.toHaveBeenCalled()
    expect(controller.state.conflict?.theirs.tags).toEqual(['原'])
  })

  it('C3 从旧接口打开后直接发布，标签到了不算别处改过', async () => {
    const server = rollout(post(1, tagged('文', '原')), 'old')
    server.use('new')
    controller.edit(tagged('改'))
    const result = await controller.act('publish', controller.state)

    expect(result.ok).toBe(true)
    expect(server.held().tags).toEqual(['原'])
  })

  /** Opened over the old API, then a save of the body alone that gets no answer. */
  async function loseBodySave(landed: boolean) {
    const server = rollout(post(1, tagged('文', '原')), 'old')
    if (landed) server.loseNext()
    else save.mockResolvedValueOnce(lost)
    await type(tagged('改'))
    expect(controller.state).toMatchObject({ dirty: true, tagsUnknown: true })
    return server
  }

  it.each([
    ['其实存上了', true],
    ['没有存上', false],
  ])('F1 只改正文的保存没回音（%s），重试时才见到标签：不清掉', async (_, landed) => {
    const server = await loseBodySave(landed)
    server.use('new')
    await controller.flush()

    expect(server.held()).toMatchObject({ bodyMarkdown: '改', tags: ['原'] })
    expect(sent().filter((fields) => 'tags' in fields)).toEqual([])
    expect(controller.state).toMatchObject({ phase: 'saved', dirty: false })
    expect(controller.state.fields).toEqual(tagged('改', '原'))
  })

  it.each([
    ['内容没变', '文'],
    ['又改了正文', '改'],
  ])('F1 发布没确认，之后保存时才见到标签（%s）：不清掉', async (_, body) => {
    const server = rollout(post(1, tagged('文', '原')), 'old')
    server.loseNext()
    get.mockResolvedValueOnce(lost)
    await controller.act('publish', controller.state)
    expect(controller.state.unconfirmed).toBe(true)
    server.use('new')
    controller.edit(tagged(body))
    await controller.flush()

    expect(server.held()).toMatchObject({ bodyMarkdown: body, tags: ['原'] })
    expect(controller.state).toMatchObject({ dirty: false, unconfirmed: false })
    expect(controller.state.fields.tags).toEqual(['原'])
  })

  /** The lost save arrives just before the next one, which is refused; the new API answers then. */
  function arriveLate(server: ReturnType<typeof rollout>) {
    save.mockImplementationOnce(async () => {
      server.elsewhere(tagged('改', '原'))
      server.use('new')
      return conflict(server.held().version)
    })
  }

  it('F1 没回音的保存晚到引出 409，再读时才见到标签：第二次发送不清掉', async () => {
    const server = await loseBodySave(false)
    arriveLate(server)
    controller.edit(tagged('再改'))
    await controller.flush()

    expect(save).toHaveBeenCalledTimes(3)
    expect(server.held()).toMatchObject({ bodyMarkdown: '再改', tags: ['原'] })
    expect(controller.state).toMatchObject({ phase: 'saved', dirty: false })
  })

  /** Holds the next answer to a read back until the returned function is called. */
  function holdRead(server: ReturnType<typeof rollout>) {
    const answer = later<Awaited<ReturnType<AdminApi['get']>>>()
    get.mockReturnValueOnce(answer.promise)
    return () => answer.answer({ ok: true, data: server.held() })
  }

  it.each([
    ['其实存上了', true],
    ['没有存上', false],
  ])('F1 重试的回读途中加了标签（%s）：进冲突，两边的标签都在', async (_, landed) => {
    const server = await loseBodySave(landed)
    server.use('new')
    const answer = holdRead(server)
    const saving = controller.flush()
    await pass(0)
    controller.edit(tagged('改', '新'))
    answer()
    await saving
    await pass(3000)

    expect(controller.state.conflict?.theirs.tags).toEqual(['原'])
    expect(controller.state.fields).toEqual(tagged('改', '新'))
    expect(server.held().tags).toEqual(['原'])
  })

  it('F1 409 之后的回读途中加了标签：进冲突，两边的标签都在', async () => {
    const server = await loseBodySave(false)
    arriveLate(server)
    controller.edit(tagged('再改'))
    const answer = later<void>()
    get.mockImplementationOnce(async () => ({
      ok: true,
      data: stripped(server.held()),
    }))
    get.mockImplementationOnce(async () => {
      await answer.promise
      return { ok: true, data: server.held() }
    })
    const saving = controller.flush()
    await pass(0)
    controller.edit(tagged('再改', '新'))
    answer.answer()
    await saving
    await pass(3000)

    expect(controller.state.conflict?.theirs.tags).toEqual(['原'])
    expect(controller.state.fields).toEqual(tagged('再改', '新'))
    expect(server.held().tags).toEqual(['原'])
  })

  it('F1 回读途中加了标签而服务器没有标签：正文与新标签都存上', async () => {
    const server = rollout(post(1, tagged('文')), 'old')
    save.mockResolvedValueOnce(lost)
    await type(tagged('改'))
    server.use('new')
    const answer = holdRead(server)
    const saving = controller.flush()
    await pass(0)
    controller.edit(tagged('改', '新'))
    answer()
    await saving
    await pass(3000)

    expect(controller.state.conflict).toBeUndefined()
    expect(server.held()).toMatchObject({ bodyMarkdown: '改', tags: ['新'] })
    expect(controller.state).toMatchObject({ phase: 'saved', dirty: false })
  })
})

describe('文章语言', () => {
  type Written = Pick<PostFields, 'language'> & { body?: string }
  const lost = failed({ kind: 'network' })
  const fieldsOf = ({ body = '文', language }: Written): PostFields => ({
    ...written(body),
    language,
  })
  const en = (body?: string) => fieldsOf({ language: 'en', ...(body !== undefined && { body }) })
  const zh = (body?: string) => fieldsOf({ language: 'zh', ...(body !== undefined && { body }) })
  const stored = (version: number, fields: PostFields, over: Partial<AdminPost> = {}) =>
    post(version, fields, { language: fields.language, ...over })

  /**
   * One post behind two APIs, switched at will: the old one, from before languages, reports none
   * and refuses a request that holds one. `null` is a post not created yet.
   */
  function rollout(from: AdminPost | null, opened: 'old' | 'new' = 'new') {
    let held = from
    let api = opened
    let losing = false
    const stripped = (whole: AdminPost) => {
      const answer = { ...whole }
      if (api === 'old') delete answer.language
      return answer
    }
    const refused = (fields: object) => api === 'old' && 'language' in fields
    const refusal = () =>
      failed({
        kind: 'validation',
        errors: [{ field: 'body', code: 'invalid_format', message: '格式不正确' }],
      })
    const reply = <T>(result: T) => {
      if (!losing) return result
      losing = false
      return lost
    }
    start(from && stripped(from))
    get.mockImplementation(async () =>
      held ? { ok: true, data: stripped(held) } : failed({ kind: 'not_found' }),
    )
    create.mockImplementation(async (id, fields) => {
      if (refused(fields)) return refusal()
      const existing = held !== null
      held ??= stored(1, { ...zh(''), ...fields }, { id })
      return reply({ ok: true, data: { ...stripped(held), existing } } as const)
    })
    save.mockImplementation(async (_, version, fields) => {
      if (refused(fields)) return refusal()
      const differs = Object.entries(fields).some(
        ([name, value]) => JSON.stringify(held![name as keyof AdminPost]) !== JSON.stringify(value),
      )
      if (differs) {
        if (version !== held!.version) return conflict(held!.version)
        held = { ...held!, ...fields, version: version + 1 }
      }
      return reply({ ok: true, data: stripped(held!) } as const)
    })
    const act =
      (over: () => Partial<AdminPost>): AdminApi['publish'] =>
      async (_, version) => {
        if (version !== held!.version) return conflict(held!.version)
        held = { ...held!, ...over(), hasUnpublishedChanges: false, version: version + 1 }
        return reply({ ok: true, data: stripped(held) } as const)
      }
    publish.mockImplementation(act(() => ({ status: 'published' })))
    discard.mockImplementation(act(() => zh('线上')))
    return {
      use(next: 'old' | 'new') {
        api = next
      },
      loseNext() {
        losing = true
      },
      elsewhere(fields: PostFields) {
        held = { ...held!, ...fields, version: held!.version + 1 }
      },
      /** The post is deleted elsewhere. */
      drop() {
        held = null
      },
      held: () => held!,
    }
  }

  const sent = () => save.mock.calls.map(([, , fields]) => fields)
  const languagesSent = () =>
    [...create.mock.calls.map(([, fields]) => fields), ...sent()].map(({ language }) => language)

  async function type(fields: PostFields) {
    controller.edit(fields)
    await pass(3000)
  }

  /** What the author picks, which counts even where the inputs held just that. */
  const choose = (language: 'zh' | 'en') =>
    controller.edit({ ...controller.state.fields, language }, 'language')

  function kept() {
    localStorage.clear()
    const keeper = keepBackup({ id: ID, read: () => controller.state, onAvailable: vi.fn() })
    keeper.changed()
    window.dispatchEvent(new Event('pagehide'))
    keeper.close()
    return listBackups()[0]!.data
  }

  /** The page is closed and the post opened again, and the backup restored. */
  async function reopenAndRestore(server: AdminPost, data: Backup, api: 'old' | 'new' = 'new') {
    controller.dispose()
    save.mockClear()
    const reopened = rollout(server, api)
    controller.restore(data)
    await pass(3000)
    return reopened
  }

  it('语言参与自动保存与冲突处理 / 只改语言即未保存，保存请求带上语言', async () => {
    const server = rollout(stored(3, zh()))
    controller.edit(en())
    expect(controller.state).toMatchObject({ phase: 'unsaved', dirty: true })
    await pass(3000)

    expect(save.mock.calls).toEqual([[ID, 3, { ...wrote('文'), tags: undefined, language: 'en' }]])
    expect(server.held()).toMatchObject({ language: 'en', version: 4 })
    expect(controller.state).toMatchObject({ phase: 'saved', dirty: false, baseVersion: 4 })
  })

  it.each([
    ['中文', zh],
    ['英文', en],
  ])('语言参与自动保存与冲突处理 / 没改语言的保存不带语言（%s）', async (_, fields) => {
    const server = rollout(stored(1, fields()))
    await type(fields('改过'))

    expect(Object.keys(sent()[0]!)).not.toContain('language')
    expect(server.held()).toMatchObject({ ...fields('改过'), version: 2 })
    expect(controller.state).toMatchObject({ phase: 'saved', dirty: false })
  })

  it('语言参与自动保存与冲突处理 / 改了又改回：不保存', async () => {
    rollout(stored(1, en()))
    controller.edit(zh())
    await type(en())
    await pass(60_000)

    expect(controller.state.dirty).toBe(false)
    expect(save).not.toHaveBeenCalled()
  })

  it('语言参与自动保存与冲突处理 / 保存途中改语言：随后再存', async () => {
    const server = rollout(stored(1, zh()))
    const first = later<Awaited<ReturnType<AdminApi['save']>>>()
    save.mockReturnValueOnce(first.promise)
    await type(zh('改过'))
    server.elsewhere(zh('改过'))
    controller.edit(en('改过'))
    first.answer({ ok: true, data: server.held() })
    await pass(3000)

    expect(languagesSent()).toEqual([undefined, 'en'])
    expect(server.held()).toMatchObject(en('改过'))
    expect(controller.state).toMatchObject({ phase: 'saved', dirty: false })
  })

  it('语言参与自动保存与冲突处理 / 带语言的保存没收到回音后改回：仍带上语言', async () => {
    const server = rollout(stored(1, zh()))
    server.loseNext()
    await type(en())
    expect(server.held().language).toBe('en')
    await type(zh())

    expect(server.held().language).toBe('zh')
    expect(languagesSent()).toEqual(['en', 'zh'])
    expect(controller.state).toMatchObject({ phase: 'saved', dirty: false })
    expect(controller.state.conflict).toBeUndefined()
  })

  it('语言参与自动保存与冲突处理 / 不带语言的保存没收到回音：之后仍不带', async () => {
    rollout(stored(1, en()))
    save.mockResolvedValueOnce(lost)
    await type(en('一'))
    await type(en('二'))

    expect(languagesSent()).toEqual([undefined, undefined])
    expect(controller.state).toMatchObject({ phase: 'saved', dirty: false })
  })

  it('语言参与自动保存与冲突处理 / 不合法的值的原因，改了语言就不再算数', async () => {
    rollout(stored(1, zh(), { status: 'published' }))
    const errors = [{ field: 'language', code: 'invalid_format', message: '格式不正确' }]
    publish.mockResolvedValue(failed({ kind: 'validation', errors }))
    await controller.act('publish', controller.state)
    expect(actionErrors(controller.state)).toEqual(errors)
    controller.edit(en())

    expect(actionErrors(controller.state)).toEqual([])
  })

  describe('两处改语言', () => {
    /** Both pages read version 3; the other one saved English, this one a new text. */
    async function bothChanged() {
      const server = rollout(stored(3, zh()))
      server.elsewhere(en())
      await type(zh('乙'))
      expect(controller.state.conflict?.theirs).toMatchObject({ language: 'en', version: 4 })
      expect(controller.state.fields).toEqual(zh('乙'))
      return server
    }

    it('两处改语言 / 选本机内容：连语言一起盖上去', async () => {
      const server = await bothChanged()
      await controller.resolveMine()

      expect(server.held()).toMatchObject(zh('乙'))
      expect(sent().at(-1)?.language).toBe('zh')
    })

    it('两处改语言 / 改用别处的：语言跟着换，之后的保存不带', async () => {
      const server = await bothChanged()
      controller.resolveTheirs()
      expect(controller.state.fields).toEqual(en())
      await type(en('再写'))

      expect(sent().at(-1)?.language).toBeUndefined()
      expect(server.held()).toMatchObject(en('再写'))
    })

    it('两处改语言 / 不带语言的保存回应出别处的语言：按冲突处理，不静默盖掉', async () => {
      const server = rollout(stored(1, zh()))
      server.elsewhere(en('新'))
      await type(zh('新'))

      expect(controller.state.conflict?.theirs.language).toBe('en')
      expect(controller.state.dirty).toBe(true)
      expect(server.held().language).toBe('en')
    })
  })

  describe('选择文章语言', () => {
    it.each([
      ['中文', zh, undefined],
      ['英文', en, 'en'],
    ] as const)('选择文章语言 / 新建时选%s', async (_, fields, language) => {
      const server = rollout(null)
      await type(fields())

      expect(create).toHaveBeenCalledTimes(1)
      expect(languagesSent()).toEqual([language])
      expect('language' in create.mock.calls[0]![1]).toBe(language !== undefined)
      expect(server.held().language).toBe(language ?? 'zh')
      expect(controller.state).toMatchObject({ phase: 'saved', dirty: false })
    })

    it('空白新文章只改语言 / 不创建草稿，也不算未保存；写了字才带着语言建', async () => {
      rollout(null)
      await type(en(''))
      await pass(60_000)
      await controller.flush()

      expect(create).not.toHaveBeenCalled()
      expect(controller.state).toMatchObject({ dirty: false, fields: en('') })

      await type(en('文'))
      expect(create.mock.calls.map(([, { language }]) => language)).toEqual(['en'])
      expect(controller.state.phase).toBe('saved')
    })

    it('空白新文章只改语言 / 没建成后清空，只剩语言：不创建草稿', async () => {
      rollout(null)
      create.mockResolvedValueOnce(lost)
      await type(en())
      await type(en(''))

      expect(create).toHaveBeenCalledTimes(1)
      expect(controller.state.dirty).toBe(false)
    })

    it('选择文章语言 / 带英文的新建没回音、其实建成了，又改回中文：存成中文', async () => {
      const server = rollout(null)
      server.loseNext()
      await type(en())
      await type(zh())

      expect(server.held().language).toBe('zh')
      expect(controller.state.conflict).toBeUndefined()
      expect(controller.state).toMatchObject({ phase: 'saved', dirty: false })
    })

    it('选择文章语言 / 编号上已有别处建的英文草稿：进冲突，不盖掉', async () => {
      rollout(null)
      create.mockResolvedValueOnce({
        ok: true,
        data: { ...stored(1, en()), existing: true },
      })
      await type(zh())

      expect(controller.state.conflict?.theirs.language).toBe('en')
      expect(save).not.toHaveBeenCalled()
    })
  })

  describe('放弃与删除', () => {
    it('放弃修改 / 语言回到已发布的值', async () => {
      const over = { status: 'published', hasUnpublishedChanges: true } as const
      rollout(stored(2, en('改过'), over))
      const result = await controller.act('discard', controller.state)

      expect(result.ok).toBe(true)
      expect(controller.state.fields).toEqual(zh('线上'))
      expect(controller.state.dirty).toBe(false)
    })

    it('放弃修改 / 途中改了语言：留着并保存', async () => {
      const server = rollout(stored(2, zh('线上'), { status: 'published' }))
      const discarding = controller.act('discard', controller.state)
      controller.edit(en('线上'))
      await discarding
      await pass(3000)

      expect(server.held().language).toBe('en')
      expect(controller.state.fields.language).toBe('en')
    })

    it('放弃修改 / 没收到回音、后来认出已放弃：随输入换掉的语言不再算意外', async () => {
      const over = { status: 'published', hasUnpublishedChanges: true } as const
      const server = rollout(stored(2, en('改过'), over), 'old')
      choose('zh')
      server.loseNext()
      get.mockResolvedValueOnce(lost)
      await controller.act('discard', controller.state)
      server.elsewhere(en('线上'))
      server.use('new')
      window.dispatchEvent(new Event('online'))
      await pass(0)
      expect(controller.state.fields).toEqual(en('线上'))

      await type(en('再写'))

      expect(controller.state.conflict).toBeUndefined()
      expect(controller.state).toMatchObject({ phase: 'saved', dirty: false })
      expect(server.held()).toMatchObject(en('再写'))
    })

    it('正在编辑的草稿已被删除 / 另存带上英文', async () => {
      const server = rollout(stored(1, en()))
      server.drop()
      save.mockResolvedValueOnce(failed({ kind: 'deleted' }))
      await type(en('改'))
      expect(controller.state.gone).toBe(true)
      await controller.saveAsNew()

      expect(create.mock.calls.map(([id, { language }]) => [id, language])).toEqual([
        [NEXT_ID, 'en'],
      ])
      expect(controller.state).toMatchObject({ phase: 'saved', gone: false, dirty: false })
    })

    it('正在编辑的草稿已被删除 / 只剩语言时不另存', async () => {
      rollout(stored(1, zh()))
      save.mockResolvedValueOnce(failed({ kind: 'deleted' }))
      await type(en(''))

      expect(await controller.saveAsNew()).toBe(false)
      expect(create).not.toHaveBeenCalled()
    })
  })

  describe('上线期间新旧版本混用仍能写作', () => {
    it('回应里没有语言 / 语言未知，改标题的保存不带；新后端的值随后被采用', async () => {
      const server = rollout(stored(1, en()), 'old')
      expect(controller.state).toMatchObject({ languageUnknown: true, languageUnchecked: false })
      await type({ ...controller.state.fields, title: '新标题' })

      expect(Object.keys(sent()[0]!)).not.toContain('language')
      expect(controller.state).toMatchObject({ phase: 'saved', dirty: false })
      expect(controller.state.languageUnknown).toBe(true)
      expect(server.held()).toMatchObject({ title: '新标题', language: 'en' })

      server.use('new')
      await type({ ...controller.state.fields, title: '再改' })
      expect(Object.keys(sent()[1]!)).not.toContain('language')
      expect(controller.state).toMatchObject({ languageUnknown: false, dirty: false })
      expect(controller.state.fields.language).toBe('en')
      expect(controller.state.conflict).toBeUndefined()
      expect(server.held()).toMatchObject({ title: '再改', language: 'en' })
    })

    it('回应里没有语言 / 放弃掉一次没回应的语言改动后接着写：过时的语言不随保存发出', async () => {
      const server = rollout(stored(1, en(), { status: 'published', hasUnpublishedChanges: true }))
      server.loseNext()
      choose('zh')
      await pass(3000)
      server.use('old')
      await controller.act('discard', controller.state)
      // The inputs hold the last language heard of; the server has the one it went back to.
      expect(controller.state.fields.language).toBe('en')
      expect(server.held().language).toBe('zh')

      server.use('new')
      await type({ ...controller.state.fields, bodyMarkdown: '放弃后再写' })

      expect(Object.keys(sent().at(-1)!)).not.toContain('language')
      expect(server.held()).toMatchObject({ bodyMarkdown: '放弃后再写', language: 'zh' })
    })

    it('回应里没有语言 / 本页见过语言：沿用，不当成中文', async () => {
      const server = rollout(stored(1, en()))
      server.use('old')
      await type(en('改'))
      expect(controller.state).toMatchObject({ dirty: false, languageUnknown: false })
      expect(controller.state.fields.language).toBe('en')
      expect(controller.state.post?.language).toBe('en')
      server.use('new')
      await type(zh('改'))

      expect(languagesSent()).toEqual([undefined, 'zh'])
      expect(server.held().language).toBe('zh')
    })

    it('回应里没有语言 / 从旧后端打开后直接发布：英文不变，不说别处改过', async () => {
      const server = rollout(stored(1, en()), 'old')
      server.use('new')
      controller.edit({ ...controller.state.fields, bodyMarkdown: '改' })
      const result = await controller.act('publish', controller.state)

      expect(result.ok).toBe(true)
      expect(server.held()).toMatchObject(en('改'))
      expect(controller.state).toMatchObject({ refreshed: false, dirty: false })
      expect(controller.state.fields.language).toBe('en')
    })

    it('回应里没有语言 / 别处改了语言而旧后端回应冲突，选本机内容：不盖掉没见过的', async () => {
      const server = rollout(stored(1, zh()))
      server.elsewhere(en('别处'))
      server.use('old')
      await type(zh('改'))
      expect(controller.state.conflict).toBeDefined()
      server.use('new')
      await controller.resolveMine()

      expect(server.held()).toMatchObject(en('改'))
      expect(controller.state.fields.language).toBe('en')
      expect(controller.state.dirty).toBe(false)
    })

    it('回应里没有语言 / 动过语言，服务器是另一个非默认值：先读一次，进冲突', async () => {
      const server = rollout(stored(1, en()), 'old')
      choose('zh')
      expect(controller.state).toMatchObject({
        dirty: true,
        languageUnknown: false,
        languageUnchecked: true,
      })
      server.use('new')
      await pass(3000)

      expect(save).not.toHaveBeenCalled()
      expect(controller.state.conflict?.theirs.language).toBe('en')
      expect(controller.state.fields.language).toBe('zh')
      await controller.resolveMine()
      expect(server.held().language).toBe('zh')
    })

    it('回应里没有语言 / 选了英文又选回中文，服务器是英文：仍算选过，进冲突', async () => {
      const server = rollout(stored(1, en()), 'old')
      controller.edit({ ...controller.state.fields, language: 'en' })
      controller.edit({ ...controller.state.fields, language: 'zh' })
      expect(controller.state).toMatchObject({ dirty: true, languageUnchecked: true })
      server.use('new')
      await pass(3000)

      expect(controller.state.conflict?.theirs.language).toBe('en')
      expect(server.held().language).toBe('en')
    })

    it.each([
      ['选中文、服务器也是中文：不用存', 'zh', zh, []],
      ['选英文、服务器是中文：存上英文', 'en', zh, ['en']],
      ['选英文、服务器也是英文：不用存', 'en', en, []],
    ] as const)('回应里没有语言 / %s', async (_, language, server, expected) => {
      const { use, held } = rollout(stored(1, server()), 'old')
      choose(language)
      use('new')
      await pass(3000)

      expect(languagesSent()).toEqual(expected)
      expect(held().language).toBe(language)
      expect(controller.state).toMatchObject({ dirty: false, languageUnchecked: false })
      expect(controller.state.conflict).toBeUndefined()
      expect(controller.state.fields.language).toBe(language)
    })

    it.each(['zh', 'en'] as const)(
      '回应里没有语言 / 选了 %s 而回读仍是旧后端：不发，选择还在，之后能重试',
      async (language) => {
        const server = rollout(stored(1, zh()), 'old')
        choose(language)
        await pass(3000)

        expect(save).not.toHaveBeenCalled()
        expect(controller.state).toMatchObject({
          phase: 'failed',
          dirty: true,
          failure: { kind: 'server', status: 503 },
        })
        expect(kept()).toMatchObject({ language, baseVersion: 0 })
        server.use('new')
        await controller.flush()
        expect(server.held().language).toBe(language)
        expect(controller.state).toMatchObject({ dirty: false })
      },
    )

    it('回应里没有语言 / 保存途中选了中文，回应带出英文：进冲突', async () => {
      const server = rollout(stored(1, en()), 'old')
      const first = later<Awaited<ReturnType<AdminApi['save']>>>()
      save.mockReturnValueOnce(first.promise)
      await type({ ...controller.state.fields, bodyMarkdown: '改' })
      choose('zh')
      server.elsewhere(en('改'))
      first.answer({ ok: true, data: server.held() })
      await pass(3000)

      expect(controller.state.conflict?.theirs.language).toBe('en')
      expect(controller.state.fields.language).toBe('zh')
      expect(server.held().language).toBe('en')
    })

    it('回应里没有语言 / 保存途中选了中文就点发布：先弄清语言，不照英文发出去', async () => {
      const server = rollout(stored(1, en()), 'old')
      const first = later<Awaited<ReturnType<AdminApi['save']>>>()
      save.mockReturnValueOnce(first.promise)
      await type({ ...controller.state.fields, bodyMarkdown: '改' })
      const unsaid = stored(2, en('改'))
      delete unsaid.language
      server.elsewhere(en('改'))
      choose('zh')
      const publishing = controller.act('publish', controller.state)
      server.use('new')
      first.answer({ ok: true, data: unsaid })
      await publishing

      expect(publish).not.toHaveBeenCalled()
      expect(controller.state.conflict?.theirs.language).toBe('en')
    })

    it('新页面配旧后端 / 没动语言的新建与保存照常成功', async () => {
      const server = rollout(null, 'old')
      await type(zh())
      await type(zh('改'))

      expect(languagesSent()).toEqual([undefined, undefined])
      expect(server.held().bodyMarkdown).toBe('改')
      expect(controller.state).toMatchObject({ phase: 'saved', dirty: false })
    })

    it.each([
      ['新建', null],
      ['改语言', stored(1, zh())],
    ])('新页面配旧后端 / %s带英文得 400：内容在页面与备份里，之后能存上', async (_, from) => {
      const server = rollout(from)
      server.use('old')
      await type(en('新写的'))

      expect(controller.state).toMatchObject({
        phase: 'failed',
        dirty: true,
        fields: en('新写的'),
        failure: { kind: 'validation' },
      })
      expect(kept()).toMatchObject(en('新写的'))
      server.use('new')
      expect(await controller.flush()).toBe(true)
      expect(server.held()).toMatchObject(en('新写的'))
      expect(controller.state).toMatchObject({ phase: 'saved', dirty: false })
    })

    it('新页面配旧后端 / 得 400 后接着写，自动保存会再试', async () => {
      const server = rollout(stored(1, zh()))
      server.use('old')
      await type(en())
      server.use('new')
      await type(en('接着写'))

      expect(server.held()).toMatchObject(en('接着写'))
    })
  })

  describe('未保存内容的本机备份', () => {
    it('恢复文章语言 / 改选英文后关掉，恢复后仍是英文并存上', async () => {
      const server = stored(1, zh())
      rollout(server)
      save.mockResolvedValue(lost)
      await type(en())
      const reopened = await reopenAndRestore(server, kept())

      expect(controller.state.fields.language).toBe('en')
      expect(reopened.held().language).toBe('en')
      expect(controller.state).toMatchObject({ phase: 'saved', dirty: false })
    })

    it('旧的本机备份 / 没有语言：沿用当前的英文，保存不带语言', async () => {
      const old: PostInputFields = en('没存的')
      delete old.language
      const changedAt = '2026-12-20T00:00:00Z'
      rollout(null)
      const server = await reopenAndRestore(stored(1, en()), { ...old, baseVersion: 1, changedAt })

      expect(controller.state.fields).toEqual(en('没存的'))
      expect(languagesSent()).toEqual([undefined])
      expect(server.held()).toMatchObject(en('没存的'))
    })

    it('恢复文章语言 / 没见过语言时选了中文，服务器是英文：恢复后进冲突', async () => {
      const server = stored(1, en())
      rollout(server, 'old')
      choose('zh')
      const data = kept()
      expect(data).toMatchObject({ language: 'zh', baseVersion: 0 })
      await reopenAndRestore(server, data)

      expect(save).not.toHaveBeenCalled()
      expect(controller.state.conflict?.theirs.language).toBe('en')
      expect(controller.state.fields.language).toBe('zh')
    })

    it('恢复文章语言 / 恢复时仍是旧后端：选过的中文不丢，新后端生效后再比', async () => {
      const server = stored(1, en())
      rollout(server, 'old')
      choose('zh')
      const reopened = await reopenAndRestore(server, kept(), 'old')

      expect(controller.state).toMatchObject({ dirty: true, languageUnchecked: true })
      reopened.use('new')
      await controller.flush()
      expect(controller.state.conflict?.theirs.language).toBe('en')
      expect(reopened.held().language).toBe('en')
    })
  })
})

describe('放弃修改时才见到没见过的字段', () => {
  const NETWORK = failed({ kind: 'network' })
  type Name = 'tags' | 'language'
  type Value = { language?: 'zh' | 'en'; tags?: string[] }
  const FIELDS_SEEN_LATE: [string, Name, Value][] = [
    ['语言', 'language', { language: 'en' }],
    ['标签', 'tags', { tags: ['甲'] }],
  ]

  /**
   * A published post with unpublished changes, opened through an API that does not report `name`.
   * Both versions hold `value` there.
   */
  function open(name: Name, value: Value) {
    const whole = (body: string): PostFields => ({
      ...written(body),
      language: 'zh',
      ...value,
    })
    const make = (version: number, body: string, changed: boolean) =>
      post(version, whole(body), {
        language: whole(body).language,
        status: 'published',
        hasUnpublishedChanges: changed,
      })
    let held = make(4, '草稿', true)
    let old = true
    const answer = () => {
      const told = { ...held }
      if (old) delete told[name]
      return { ok: true, data: told } as const
    }
    start(answer().data)
    get.mockImplementation(async () => answer())
    const land = () => {
      held = make(held.version + 1, '线上', false)
    }
    discard.mockImplementation(async (_, version) => {
      if (version !== held.version) return conflict(held.version)
      land()
      return answer()
    })
    publish.mockImplementation(async (_, version) => {
      if (version !== held.version) return conflict(held.version)
      held = make(held.version + 1, held.bodyMarkdown, false)
      return answer()
    })
    save.mockImplementation(async (_, version, fields) => {
      if (version !== held.version) return conflict(held.version)
      held = { ...held, ...fields, version: version + 1, hasUnpublishedChanges: true }
      return answer()
    })
    return {
      whole,
      land,
      answer,
      use(next: 'old' | 'new') {
        old = next === 'old'
      },
      elsewhere(body: string) {
        held = make(held.version + 1, body, true)
      },
      held: () => held,
    }
  }

  async function online() {
    window.dispatchEvent(new Event('online'))
    await pass(0)
  }

  /** The inputs hold the version readers see, and nothing is written back. */
  async function expectDiscarded(server: ReturnType<typeof open>) {
    expect(controller.state.fields).toEqual(server.whole('线上'))
    expect(controller.state.dirty).toBe(false)
    await pass(60_000)
    expect(save).not.toHaveBeenCalled()
    expect(server.held().bodyMarkdown).toBe('线上')
  }

  describe.each(FIELDS_SEEN_LATE)('%s', (_, name, value) => {
    it('放弃修改 / 回应才带出它：输入换成线上的，不写回去', async () => {
      const server = open(name, value)
      server.use('new')
      expect((await controller.act('discard', controller.state)).ok).toBe(true)

      await expectDiscarded(server)
    })

    it('放弃修改 / 回应丢失，读到时才带出它：同样不写回去', async () => {
      const server = open(name, value)
      server.use('new')
      discard.mockImplementationOnce(async () => {
        server.land()
        return NETWORK
      })
      expect((await controller.act('discard', controller.state)).ok).toBe(true)

      await expectDiscarded(server)
    })

    it('放弃修改 / 再做一次又没回音，之后认出已放弃：不写回去', async () => {
      const server = open(name, value)
      server.use('new')
      discard.mockResolvedValueOnce(NETWORK)
      discard.mockImplementationOnce(async () => {
        server.land()
        return NETWORK
      })
      get.mockImplementationOnce(async () => server.answer())
      get.mockResolvedValueOnce(NETWORK)
      await controller.act('discard', controller.state)
      expect(controller.state.unconfirmed).toBe(true)
      await online()

      await expectDiscarded(server)
    })

    it.each(['有', '没有'])(
      '放弃其实已做成，之前打开的发布框才确认（服务器上%s值）：看到的内容放回来，要再确认',
      async (has) => {
        const server = open(name, has === '有' ? value : {})
        discard.mockImplementationOnce(async () => {
          server.land()
          return NETWORK
        })
        get.mockResolvedValueOnce(NETWORK)
        await controller.act('discard', controller.state)
        const seen = controller.state
        server.use('new')
        await online()
        expect(controller.state.fields).toEqual(server.whole('线上'))

        expect((await controller.act('publish', seen)).ok).toBe(false)
        expect(publish).not.toHaveBeenCalled()
        expect(controller.state.fields).toEqual(server.whole('草稿'))
      },
    )

    it('发布没回音，确认框打开后才认出已发布：按成功处理', async () => {
      const server = open(name, value)
      publish.mockImplementationOnce(async (id, version) => {
        await publish.getMockImplementation()!(id, version)
        return NETWORK
      })
      get.mockResolvedValueOnce(NETWORK)
      await controller.act('publish', controller.state)
      const seen = controller.state
      server.use('new')
      await online()
      publish.mockClear()

      expect((await controller.act('publish', seen)).ok).toBe(true)
      expect(publish).not.toHaveBeenCalled()
      expect(controller.state.refreshed).toBe(false)
    })

    it('没见过时选的与服务器相同：了结后，别处改过只刷新，不进冲突', async () => {
      const server = open(name, value)
      controller.edit({ ...controller.state.fields, ...value }, 'language')
      server.use('new')
      await pass(3000)
      expect(controller.state.dirty).toBe(false)
      expect(save).not.toHaveBeenCalled()
      server.elsewhere('别处')
      server.use('old')
      unpublish.mockResolvedValue(conflict(5))
      await controller.act('unpublish', controller.state)

      expect(controller.state.conflict).toBeUndefined()
      expect(controller.state.fields.bodyMarkdown).toBe('别处')
    })
  })

  it.each<[string, Name, Value, Value]>([
    ['标签', 'tags', { tags: ['甲'] }, { tags: ['新'] }],
    ['语言', 'language', { language: 'en' }, { language: 'zh' }],
  ])('放弃修改 / 途中才设的%s留着，进冲突而不丢', async (_, name, value, set) => {
    const server = open(name, value)
    server.use('new')
    const waiting = later<void>()
    const land = discard.getMockImplementation()!
    discard.mockImplementationOnce(async (id, version) => {
      await waiting.promise
      return land(id, version)
    })
    const discarding = controller.act('discard', controller.state)
    await pass(0)
    controller.edit({ ...controller.state.fields, ...set }, name === 'language' ? name : undefined)
    waiting.answer()
    await discarding
    await pass(3000)

    expect(controller.state.fields).toMatchObject(set)
    expect(controller.state.conflict?.theirs).toMatchObject(value)
    expect(save).not.toHaveBeenCalled()
  })

  it('放弃没确认成功后选了中文，之后认出已放弃：选择留着，进冲突', async () => {
    const server = open('language', { language: 'en' })
    discard.mockImplementationOnce(async () => {
      server.land()
      return NETWORK
    })
    get.mockResolvedValueOnce(NETWORK)
    await controller.act('discard', controller.state)
    controller.edit(controller.state.fields, 'language')
    server.use('new')
    await pass(3000)

    expect(controller.state.fields.language).toBe('zh')
    expect(controller.state.conflict?.theirs.language).toBe('en')
    expect(save).not.toHaveBeenCalled()
  })

  it.each<[string, Name, Value]>([
    ['标签', 'tags', { tags: ['新'] }],
    ['语言', 'language', { language: 'en' }],
  ])('放弃后放回来的%s仍算作者设的，旧后端没说时也不丢', async (_, name, set) => {
    const server = open(name, {})
    controller.edit({ ...controller.state.fields, ...set })
    discard.mockImplementationOnce(async () => {
      server.land()
      return NETWORK
    })
    get.mockResolvedValueOnce(NETWORK)
    await controller.act('discard', controller.state)
    const seen = controller.state
    await online()
    await controller.act('publish', seen)
    server.use('new')
    await controller.flush()

    expect(controller.state.fields).toMatchObject(set)
    expect(server.held()).toMatchObject({ ...set, bodyMarkdown: '草稿' })
  })

  it('放弃后放回来的中文是选过的：见到服务器是英文时进冲突，不丢', async () => {
    const server = open('language', { language: 'en' })
    controller.edit(controller.state.fields, 'language')
    discard.mockImplementationOnce(async () => {
      server.land()
      return NETWORK
    })
    get.mockResolvedValueOnce(NETWORK)
    await controller.act('discard', controller.state)
    const seen = controller.state
    await online()
    await controller.act('publish', seen)
    server.use('new')
    await controller.flush()

    expect(controller.state.fields).toMatchObject({ bodyMarkdown: '草稿', language: 'zh' })
    expect(controller.state.conflict?.theirs.language).toBe('en')
  })

  it('恢复标签 / 恢复删空标签的备份而服务器没报标签：之后见到标签进冲突，不盖掉', async () => {
    const server = open('tags', { tags: ['甲'] })
    const changedAt = '2026-12-20T00:00:00Z'
    controller.restore({ ...written('草稿'), tags: [], baseVersion: 0, changedAt })
    server.use('new')
    controller.edit({ ...controller.state.fields, bodyMarkdown: '改' })
    await pass(3000)

    expect(controller.state.conflict?.theirs.tags).toEqual(['甲'])
    expect(controller.state.fields.tags).toEqual([])
    expect(server.held().tags).toEqual(['甲'])
  })
})

describe('选择文章语言：从没见过语言', () => {
  function open(language?: 'en') {
    const from = post(1, written('文'))
    delete from.language
    start(language ? { ...from, language } : from)
    return from
  }

  it('回应里没有语言 / 从没见过才为真，选过或见到后为假', async () => {
    const from = open()
    expect(controller.state.languageNeverSeen).toBe(true)
    controller.edit(controller.state.fields, 'language')
    expect(controller.state.languageNeverSeen).toBe(false)
    controller.dispose()

    open()
    save.mockResolvedValue({ ok: true, data: { ...from, version: 2, language: 'en' } })
    controller.edit({ ...controller.state.fields, bodyMarkdown: '改' })
    await pass(3000)
    expect(controller.state.languageNeverSeen).toBe(false)
  })

  it('回应里没有语言 / 见过之后别处改过而没说：未知，但不是从没见过', async () => {
    const from = open('en')
    save.mockResolvedValue(conflict(2))
    get.mockResolvedValue({ ok: true, data: { ...from, version: 2, bodyMarkdown: '别处' } })
    controller.edit({ ...controller.state.fields, bodyMarkdown: '改' })
    await pass(3000)
    controller.resolveTheirs()

    expect(controller.state).toMatchObject({ languageUnknown: true, languageNeverSeen: false })
    expect(controller.state.fields.language).toBe('en')
  })

  it('选择文章语言 / 新文章不算没见过', () => {
    start(null)

    expect(controller.state.languageNeverSeen).toBe(false)
  })
})

describe('提交审核与等待审核时不能改', () => {
  const NETWORK: AdminFailure = { kind: 'network' }
  const UNDER_REVIEW = failed({ kind: 'under_review' })
  const PENDING = {
    review: { state: 'pending', submittedAt: '2027-01-01T01:02:03Z', reason: null },
  } as const
  const RETURNED = {
    review: { state: 'returned', submittedAt: '2027-01-01T01:02:03Z', reason: '请注明出处' },
  } as const
  const ONLINE = {
    status: 'published',
    hasUnpublishedChanges: true,
    publicSlug: 'a',
    publishedAt: '2026-12-20T00:00:00Z',
    publicUpdatedAt: '2026-12-20T00:00:00Z',
  } as const
  const answer = (data: AdminPost) => ({ ok: true, data }) as const
  const draft = (body = '正文', version = 3) => post(version, written(body), { review: null })
  const pending = (body = '正文', version = 3) => post(version, written(body), PENDING)
  const idle = { phase: 'saved', dirty: false, unconfirmed: false, action: undefined } as const

  /** What submitting reads first (design D19); what `get` answers after that, a test says itself. */
  const readFirst = (latest: AdminPost) => get.mockResolvedValueOnce(answer(latest))
  /** The page shows why the post was returned, as it does when it gets to know. */
  const showReason = () => controller.reasonShown(controller.state.post!.review!.submittedAt)

  /** Another window submitted the post; this one has typed on and its save is refused. */
  async function typeWhilePending(theirs = pending()) {
    start(draft())
    save.mockResolvedValueOnce(UNDER_REVIEW)
    get.mockResolvedValue(answer(theirs))
    controller.edit(written('我写的'))
    await pass(3000)
  }

  describe('提交审核', () => {
    it('提交审核 / 提交新文章：先存好没保存的内容，再用新版本号提交', async () => {
      start(draft())
      readFirst(draft('新写的', 4))
      submit.mockResolvedValue(answer(pending('新写的', 4)))
      controller.edit(written('新写的'))

      const result = await controller.act('submit', controller.state)

      expect(result).toEqual(answer(pending('新写的', 4)))
      expect(save.mock.calls).toEqual([[ID, 3, wrote('新写的')]])
      expect(submit.mock.calls).toEqual([[ID, 4]])
      expect(save.mock.invocationCallOrder[0]).toBeLessThan(submit.mock.invocationCallOrder[0]!)
      expect(controller.state).toMatchObject({ ...idle, post: PENDING, shown: undefined })
    })

    it('提交审核 / 还没建过的文章：先新建再提交', async () => {
      start(null)
      get.mockResolvedValue(answer(draft('新写的', 1)))
      submit.mockResolvedValue(answer(pending('新写的', 1)))
      controller.edit(written('新写的'))

      expect(await controller.act('submit', controller.state)).toMatchObject({ ok: true })

      expect(create).toHaveBeenCalledTimes(1)
      expect(submit.mock.calls).toEqual([[ID, 1]])
    })

    it('提交审核 / 内容没存上：不提交', async () => {
      start(draft())
      save.mockResolvedValue(failed({ kind: 'server', status: 500 }))
      controller.edit(written('新写的'))

      expect(await controller.act('submit', controller.state)).toMatchObject({ ok: false })

      expect(submit).not.toHaveBeenCalled()
      expect(controller.state.fields).toEqual(written('新写的'))
    })

    it('提交审核 / 确认框打开后又改过：不提交，请作者再确认', async () => {
      start(draft())
      const seen = controller.state
      controller.edit(written('后来改的'))

      expect(await controller.act('submit', seen)).toMatchObject({ ok: false })

      expect(submit).not.toHaveBeenCalled()
      expect(controller.state).toMatchObject({ refreshed: true, fields: written('后来改的') })
    })

    it('提交审核 / 确认后内容在别处改过：不提交没看过的内容', async () => {
      start(draft())
      readFirst(draft())
      submit.mockResolvedValue(conflict(4))
      get.mockResolvedValue(answer(draft('别处写的', 4)))

      expect(await controller.act('submit', controller.state)).toMatchObject({
        failure: { kind: 'conflict' },
      })

      expect(submit).toHaveBeenCalledTimes(1)
      expect(controller.state).toMatchObject({ refreshed: true, fields: written('别处写的') })
    })

    it('提交审核 / 回音丢了，重读是等待审核：按成功处理', async () => {
      start(draft())
      readFirst(draft())
      submit.mockResolvedValue(failed(NETWORK))
      get.mockResolvedValue(answer(pending()))

      expect(await controller.act('submit', controller.state)).toEqual(answer(pending()))

      expect(submit).toHaveBeenCalledTimes(1)
      expect(controller.state).toMatchObject({ ...idle, post: PENDING })
    })

    it('提交审核 / 回音丢了，重读没在等待审核：再提交一次', async () => {
      start(draft())
      submit.mockResolvedValueOnce(failed(NETWORK)).mockResolvedValueOnce(answer(pending()))

      expect(await controller.act('submit', controller.state)).toMatchObject({ ok: true })

      expect(submit).toHaveBeenCalledTimes(2)
    })

    it.each([
      ['没有审核记录', { review: null }],
      ['旧接口不说', {}],
      ['是上次被退回的', RETURNED],
    ])('提交审核 / 两次都没有回音，重读%s：不算成功', async (_, over) => {
      const from = post(3, written('正文'), over)
      start(from)
      if (from.review) showReason()
      submit.mockResolvedValue(failed(NETWORK))

      expect(await controller.act('submit', controller.state)).toMatchObject({ ok: false })

      expect(submit).toHaveBeenCalledTimes(2)
      expect(controller.state).toMatchObject({
        unconfirmed: true,
        action: { kind: 'submit', unsure: true },
      })
    })

    it('提交审核 / 提交和重读都没有回音：联网后认出已提交', async () => {
      start(draft())
      readFirst(draft())
      submit.mockResolvedValue(failed(NETWORK))
      get.mockResolvedValueOnce(failed(NETWORK))
      await controller.act('submit', controller.state)
      expect(controller.state).toMatchObject({ unconfirmed: true, action: { unsure: true } })

      get.mockResolvedValue(answer(pending()))
      window.dispatchEvent(new Event('online'))
      await pass(0)

      expect(submit).toHaveBeenCalledTimes(1)
      expect(save).not.toHaveBeenCalled()
      expect(controller.state).toMatchObject({ ...idle, post: PENDING })
    })

    it('提交审核 / 确认框打开后才认出已提交：按成功处理，不再提交', async () => {
      start(draft())
      readFirst(draft())
      submit.mockResolvedValue(failed(NETWORK))
      get.mockResolvedValueOnce(failed(NETWORK))
      await controller.act('submit', controller.state)
      const seen = controller.state
      get.mockResolvedValue(answer(pending()))
      window.dispatchEvent(new Event('online'))
      await pass(0)

      expect(await controller.act('submit', seen)).toMatchObject({ ok: true })

      expect(submit).toHaveBeenCalledTimes(1)
    })

    it('提交审核 / 别处改过并已提交：不进冲突，换成那一版，请作者再确认', async () => {
      start(draft())
      readFirst(draft())
      submit.mockResolvedValue(conflict(4))
      get.mockResolvedValue(answer(pending('别处写的', 4)))

      expect(await controller.act('submit', controller.state)).toMatchObject({ ok: false })

      expect(controller.state).toMatchObject({
        conflict: undefined,
        refreshed: true,
        post: PENDING,
        fields: written('别处写的'),
      })
    })

    it('提交审核 / 提交期间又写的：留着，不自动保存', async () => {
      start(draft())
      const sent = later<Awaited<ReturnType<AdminApi['submit']>>>()
      submit.mockReturnValue(sent.promise)
      const submitting = controller.act('submit', controller.state)
      await pass(0)
      controller.edit(written('正文又写'))
      sent.answer(answer(pending()))
      await submitting
      await pass(60_000)

      expect(save).not.toHaveBeenCalled()
      expect(controller.state).toMatchObject({ dirty: true, fields: written('正文又写') })
    })

    it('提交审核 / 缺字段：给出字段原因，不在等待审核', async () => {
      const errors = [{ field: 'summary', code: 'required', message: '发布前必须填写' }]
      start(draft())
      submit.mockResolvedValue(failed({ kind: 'validation', errors }))

      await controller.act('submit', controller.state)

      expect(actionErrors(controller.state)).toEqual(errors)
      expect(controller.state.post?.review).toBeNull()
    })
  })

  it.each<AdminFailure>([
    { kind: 'pending_limit', limit: 3 },
    { kind: 'submit_limit', limit: 10 },
  ])('提交次数上限 / $kind：之后照常保存，说明仍在', async (failure) => {
    start(draft())
    submit.mockResolvedValue(failed(failure))

    await controller.act('submit', controller.state)
    controller.edit(written('正文续'))
    await pass(3000)
    controller.edit(written('正文再续'))
    expect(await controller.flush()).toBe(true)

    expect(save).toHaveBeenCalledTimes(2)
    expect(submit).toHaveBeenCalledTimes(1)
    expect(controller.state).toMatchObject({
      phase: 'saved',
      action: { kind: 'submit', failure, unsure: false },
    })
  })

  describe('再次提交前先看到退回原因', () => {
    const back = (body = '正文', version = 3) => post(version, written(body), RETURNED)

    it('读不到最新状态 / 没有提交，不说没确认；联网后也不自己提交', async () => {
      start(draft())
      get.mockResolvedValue(failed(NETWORK))

      expect(await controller.act('submit', controller.state)).toEqual(failed(NETWORK))
      expect(controller.state).toMatchObject({
        unconfirmed: false,
        withheld: undefined,
        action: { kind: 'submit', failure: NETWORK, unsure: false },
        fields: written('正文'),
      })
      get.mockResolvedValue(answer(draft()))
      window.dispatchEvent(new Event('online'))
      await pass(60_000)

      expect(submit).not.toHaveBeenCalled()
    })

    it('另一个窗口不知道被退回 / 先存，再读，不提交；显示过原因后再点才提交', async () => {
      start(draft())
      save.mockResolvedValue(answer(back('改过', 4)))
      get.mockResolvedValue(answer(back('改过', 4)))
      submit.mockResolvedValue(answer(pending('改过', 4)))
      controller.edit(written('改过'))

      expect(await controller.act('submit', controller.state)).toMatchObject({ ok: false })
      expect(save.mock.invocationCallOrder[0]).toBeLessThan(get.mock.invocationCallOrder[0]!)
      expect(submit).not.toHaveBeenCalled()
      expect(controller.state).toMatchObject({ withheld: 'returned', action: undefined })

      showReason()
      expect(await controller.act('submit', controller.state)).toMatchObject({ ok: true })
      expect(submit.mock.calls).toEqual([[ID, 4]])
    })

    it('确认之后才显示的原因 / 不算作者看过', async () => {
      start(draft())
      get.mockResolvedValue(answer(back()))
      const seen = controller.state
      controller.reasonShown(RETURNED.review.submittedAt)

      expect(await controller.act('submit', seen)).toMatchObject({ ok: false })
      expect(submit).not.toHaveBeenCalled()
    })

    it('读的时候又写的字 / 停下后留着，照常自动保存', async () => {
      start(draft())
      const read = later<Awaited<ReturnType<AdminApi['get']>>>()
      get.mockReturnValue(read.promise)
      const submitting = controller.act('submit', controller.state)
      await pass(0)
      controller.edit(written('又写的'))
      read.answer(answer(back()))
      await submitting
      await pass(3000)

      expect(submit).not.toHaveBeenCalled()
      expect(save.mock.calls).toEqual([[ID, 3, wrote('又写的')]])
      expect(controller.state).toMatchObject({ phase: 'saved', fields: written('又写的') })
    })

    it('别处改过又被退回 / 换成那一版，停在原因上，也说明别处改过', async () => {
      start(draft())
      get.mockResolvedValue(answer(back('别处写的', 4)))

      expect(await controller.act('submit', controller.state)).toMatchObject({ ok: false })
      expect(submit).not.toHaveBeenCalled()
      expect(controller.state).toMatchObject({
        withheld: 'returned',
        refreshed: true,
        fields: written('别处写的'),
      })
    })

    it('别处已经提交，内容相同 / 不再提交，不算这次提交的，也不说别处改过', async () => {
      start(draft())
      get.mockResolvedValue(answer(pending()))

      expect(await controller.act('submit', controller.state)).toMatchObject({ ok: false })
      expect(submit).not.toHaveBeenCalled()
      expect(controller.state).toMatchObject({
        ...idle,
        withheld: 'waiting',
        refreshed: false,
        post: PENDING,
      })
    })

    it('上次没读到的别处版本，提交前读到已被退回 / 停在原因上', async () => {
      start(draft())
      save.mockResolvedValueOnce(conflict(4))
      get.mockResolvedValueOnce(failed(NETWORK))
      controller.edit(written('改了又改回'))
      await pass(3000)
      controller.edit(written('正文'))
      get.mockResolvedValue(answer(back('别处写的', 4)))

      expect(await controller.act('submit', controller.state)).toMatchObject({ ok: false })
      expect(submit).not.toHaveBeenCalled()
      expect(controller.state).toMatchObject({ withheld: 'returned', post: RETURNED })
    })

    it.each(['正文', '别处写的'])(
      '提交因版本不同被拒，重读到已被退回（内容：%s）/ 停在原因上',
      async (body) => {
        start(draft())
        readFirst(draft())
        submit.mockResolvedValue(conflict(4))
        get.mockResolvedValue(answer(back(body, 4)))

        expect(await controller.act('submit', controller.state)).toMatchObject({ ok: false })
        expect(submit).toHaveBeenCalledTimes(1)
        expect(controller.state).toMatchObject({ withheld: 'returned', post: RETURNED })
      },
    )

    it('没有退回过 / 只多读一次就提交', async () => {
      start(draft())
      submit.mockResolvedValue(answer(pending()))

      expect(await controller.act('submit', controller.state)).toMatchObject({ ok: true })
      expect(get.mock.calls).toEqual([[ID]])
      expect(submit).toHaveBeenCalledTimes(1)
    })

    it.each([
      ['publish', draft()],
      ['unpublish', post(3, written('正文'), { ...ONLINE, review: null })],
      ['discard', post(3, written('正文'), { ...ONLINE, review: null })],
      ['withdraw', pending()],
    ] as const)('%s / 不多读一次：只有一个请求', async (kind, from) => {
      start(from)
      const calls = { publish, unpublish, discard, withdraw }
      calls[kind].mockResolvedValue(answer({ ...from, review: null }))

      expect(await controller.act(kind, controller.state)).toMatchObject({ ok: true })
      const all = [create, save, get, publish, unpublish, discard, submit, withdraw, remove]
      expect(all.flatMap(({ mock }): unknown[] => mock.calls)).toEqual([[ID, 3]])
      expect(calls[kind]).toHaveBeenCalledTimes(1)
    })
  })

  describe('等待审核时不能改', () => {
    it('等待审核时保存 / 保留输入，重读文章，停止自动保存', async () => {
      await typeWhilePending()

      expect(save).toHaveBeenCalledTimes(1)
      expect(get.mock.calls).toEqual([[ID]])
      expect(controller.state).toMatchObject({
        phase: 'failed',
        dirty: true,
        failure: { kind: 'under_review' },
        conflict: undefined,
        post: PENDING,
        fields: written('我写的'),
      })

      controller.edit(written('我写的更多'))
      window.dispatchEvent(new Event('online'))
      await pass(60_000)
      expect(save).toHaveBeenCalledTimes(1)
      expect(controller.state.fields).toEqual(written('我写的更多'))
    })

    it('等待审核时保存 / 本机备份还在', async () => {
      localStorage.clear()
      start(draft())
      const keeper = keepBackup({ id: ID, read: () => controller.state, onAvailable: vi.fn() })
      onChange.mockImplementation(() => keeper.changed())
      save.mockResolvedValue(UNDER_REVIEW)
      get.mockResolvedValue(answer(pending()))
      controller.edit(written('我写的'))
      await pass(60_000)

      expect(listBackups().map(({ data }) => data.bodyMarkdown)).toEqual(['我写的'])
      keeper.close()
      localStorage.clear()
    })

    it('等待审核时保存 / 重读失败：输入还在，联网后读到等待审核就不再保存', async () => {
      start(draft())
      save.mockResolvedValue(UNDER_REVIEW)
      get.mockResolvedValueOnce(failed(NETWORK)).mockResolvedValue(answer(pending()))
      controller.edit(written('我写的'))
      await pass(3000)
      expect(controller.state).toMatchObject({ phase: 'failed', fields: written('我写的') })

      window.dispatchEvent(new Event('online'))
      await pass(60_000)

      expect(save).toHaveBeenCalledTimes(1)
      expect(controller.state).toMatchObject({
        failure: { kind: 'under_review' },
        post: PENDING,
        fields: written('我写的'),
      })
    })

    it('等待审核时保存 / 重读时站长刚好退回：接着自动保存', async () => {
      await typeWhilePending(post(3, written('正文'), RETURNED))
      await pass(3000)

      expect(save).toHaveBeenCalledTimes(2)
      expect(controller.state).toMatchObject({ phase: 'saved', fields: written('我写的') })
    })

    it('打开时就在等待审核 / 恢复的内容留着，不自动保存', async () => {
      start(pending())
      controller.restore({
        ...written('本机'),
        baseVersion: 3,
        changedAt: '2027-01-01T00:00:00.000Z',
      })
      await pass(60_000)

      expect(save).not.toHaveBeenCalled()
      expect(controller.state).toMatchObject({ dirty: true, fields: written('本机') })
    })

    it('打开时就在等待审核 / 站长已退回：手动保存能存上', async () => {
      start(pending())
      controller.edit(written('我写的'))

      expect(await controller.flush()).toBe(true)

      expect(controller.state).toMatchObject({ phase: 'saved', dirty: false })
    })

    it.each(['discard', 'remove'] as const)(
      '等待审核时 %s / 被拒绝：说明原因并重读',
      async (kind) => {
        const from =
          kind === 'discard' ? post(3, written('正文'), { ...ONLINE, review: null }) : draft()
        start(from)
        get.mockResolvedValue(answer({ ...from, ...PENDING }))
        const refuse = { discard, remove }[kind]
        refuse.mockResolvedValue(UNDER_REVIEW)

        const result =
          kind === 'discard'
            ? await controller.act('discard', controller.state)
            : await controller.remove(controller.state)

        expect(result).toEqual(UNDER_REVIEW)
        expect(controller.state).toMatchObject({
          post: PENDING,
          fields: written('正文'),
          deleting: false,
          action: { kind, failure: { kind: 'under_review' }, unsure: false },
        })
      },
    )
  })

  describe('撤回', () => {
    it('撤回后修改 / 撤回，之后的修改照常自动保存', async () => {
      start(pending())
      withdraw.mockResolvedValue(answer(draft()))

      expect(await controller.act('withdraw', controller.state)).toMatchObject({ ok: true })
      expect(withdraw.mock.calls).toEqual([[ID, 3]])
      expect(controller.state).toMatchObject({ ...idle, post: { review: null } })

      controller.edit(written('再改'))
      await pass(3000)
      expect(save.mock.calls).toEqual([[ID, 3, wrote('再改')]])
      expect(controller.state.phase).toBe('saved')
    })

    it('撤回后修改 / 等待审核时留下的输入：撤回不先保存它，撤回后自己存上', async () => {
      await typeWhilePending()
      withdraw.mockResolvedValue(answer(draft()))

      expect(await controller.act('withdraw', controller.state)).toMatchObject({ ok: true })
      expect(save).toHaveBeenCalledTimes(1)
      expect(controller.state).toMatchObject({ dirty: true, fields: written('我写的') })
      await pass(3000)

      expect(save.mock.calls[1]).toEqual([ID, 3, wrote('我写的')])
      expect(controller.state).toMatchObject({ phase: 'saved', failure: undefined })
    })

    it('撤回后修改 / 别处改过再提交的：撤回后请作者选，两边都不丢', async () => {
      await typeWhilePending(pending('别处写的', 4))
      expect(controller.state).toMatchObject({ conflict: undefined, baseVersion: 3 })
      withdraw.mockResolvedValue(answer(draft('别处写的', 4)))
      get.mockResolvedValue(answer(draft('别处写的', 4)))

      expect(await controller.act('withdraw', controller.state)).toMatchObject({ ok: true })
      expect(withdraw.mock.calls).toEqual([[ID, 4]])
      save.mockResolvedValue(conflict(4))
      await pass(3000)

      expect(save.mock.lastCall).toEqual([ID, 3, wrote('我写的')])
      expect(controller.state).toMatchObject({
        fields: written('我写的'),
        conflict: { theirs: { bodyMarkdown: '别处写的' } },
      })
    })

    it('别处改过再提交 / 把输入改回原样：不当成已保存，不会盖掉别处的', async () => {
      await typeWhilePending(pending('别处写的', 4))
      controller.edit(written('正文'))

      expect(controller.state).toMatchObject({ dirty: true, baseVersion: 3 })
    })

    it('撤回 / 回音丢了，重读不在等待审核：按成功处理', async () => {
      start(pending())
      withdraw.mockResolvedValue(failed(NETWORK))
      get.mockResolvedValue(answer(draft()))

      expect(await controller.act('withdraw', controller.state)).toMatchObject({ ok: true })

      expect(withdraw).toHaveBeenCalledTimes(1)
      expect(controller.state).toMatchObject(idle)
    })

    it('撤回 / 回音丢了，重试时其实已撤回：按成功处理', async () => {
      start(pending())
      withdraw
        .mockResolvedValueOnce(failed(NETWORK))
        .mockResolvedValueOnce(failed({ kind: 'not_under_review' }))
      get.mockResolvedValueOnce(answer(pending())).mockResolvedValue(answer(draft()))

      expect(await controller.act('withdraw', controller.state)).toMatchObject({ ok: true })

      expect(controller.state).toMatchObject({ ...idle, post: { review: null } })
    })

    it('撤回 / 撤回和重读都没有回音：联网后认出来，留下的输入存上', async () => {
      await typeWhilePending()
      withdraw.mockResolvedValue(failed(NETWORK))
      get.mockResolvedValueOnce(failed(NETWORK))
      await controller.act('withdraw', controller.state)
      expect(controller.state).toMatchObject({ unconfirmed: true, action: { unsure: true } })

      get.mockResolvedValue(answer(draft()))
      window.dispatchEvent(new Event('online'))
      await pass(3000)

      expect(withdraw).toHaveBeenCalledTimes(1)
      expect(controller.state).toMatchObject({ ...idle, fields: written('我写的') })
    })

    it('撤回 / 没确认时联网，仍在等待审核：只读，不保存', async () => {
      await typeWhilePending()
      withdraw.mockResolvedValue(failed(NETWORK))
      get.mockResolvedValueOnce(failed(NETWORK))
      await controller.act('withdraw', controller.state)

      get.mockClear()
      get.mockResolvedValue(answer(pending()))
      window.dispatchEvent(new Event('online'))
      await pass(60_000)

      expect(get).toHaveBeenCalledTimes(1)
      expect(save).toHaveBeenCalledTimes(1)
      expect(controller.state).toMatchObject({ dirty: true, fields: written('我写的') })
    })

    it('重复撤回 / 站长已退回：说明原因，显示退回的原因，可以修改', async () => {
      start(pending())
      withdraw.mockResolvedValue(failed({ kind: 'not_under_review' }))
      get.mockResolvedValue(answer(post(3, written('正文'), RETURNED)))

      expect(await controller.act('withdraw', controller.state)).toMatchObject({ ok: false })
      expect(controller.state).toMatchObject({
        post: RETURNED,
        action: { kind: 'withdraw', failure: { kind: 'not_under_review' } },
      })

      controller.edit(written('改好'))
      await pass(3000)
      expect(controller.state).toMatchObject({ phase: 'saved', action: undefined })
    })

    it('撤回 / 站长已通过：不说成撤回了，换成已发布', async () => {
      start(pending())
      const approved = post(4, written('正文'), {
        ...ONLINE,
        hasUnpublishedChanges: false,
        review: null,
      })
      withdraw.mockResolvedValue(conflict(4))
      get.mockResolvedValue(answer(approved))

      expect(await controller.act('withdraw', controller.state)).toMatchObject({ ok: false })

      expect(withdraw).toHaveBeenCalledTimes(1)
      expect(controller.state).toMatchObject({
        refreshed: true,
        post: { status: 'published', version: 4 },
      })
    })
  })

  describe('等待审核时下线', () => {
    it('等待审核时下线 / 留着没保存的输入：不先保存，直接下线', async () => {
      const online = post(3, written('正文'), { ...ONLINE, review: null })
      start(online)
      save.mockResolvedValueOnce(UNDER_REVIEW)
      get.mockResolvedValue(answer({ ...online, ...PENDING }))
      controller.edit(written('我写的'))
      await pass(3000)
      unpublish.mockResolvedValue(
        answer({ ...online, status: 'unpublished', version: 4, review: null }),
      )

      expect(await controller.act('unpublish', controller.state)).toMatchObject({ ok: true })

      expect(save).toHaveBeenCalledTimes(1)
      expect(unpublish.mock.calls).toEqual([[ID, 3]])
      await pass(3000)
      expect(save.mock.calls[1]).toEqual([ID, 4, wrote('我写的')])
    })
  })

  describe('等待审核时 / 两个窗口与丢了的回音', () => {
    const online = (body: string, version: number, over: Partial<AdminPost> = {}) =>
      post(version, written(body), { ...ONLINE, review: null, ...over })
    const approved = (body: string, version: number) =>
      online(body, version, {
        hasUnpublishedChanges: false,
        publicUpdatedAt: '2027-01-01T02:00:00Z',
      })
    const later2 = { ...RETURNED.review, submittedAt: '2027-01-01T03:00:00Z' }

    /** Saves as the server does: only over the version it has. */
    const serve = (latest: AdminPost) => {
      get.mockResolvedValue(answer(latest))
      save.mockImplementation(async (_, version, fields) =>
        version === latest.version
          ? answer({ ...latest, ...fields, version: version + 1 })
          : conflict(latest.version),
      )
    }

    it.each([
      ['对方撤回', online('别处写的', 4)],
      ['站长退回', online('别处写的', 4, RETURNED)],
      ['站长通过', approved('别处写的', 5)],
    ])('等待审核时下线 / 下线请求丢了，随后%s：不盖掉别处写的，请作者选', async (_, latest) => {
      start(online('正文', 3))
      save.mockResolvedValueOnce(UNDER_REVIEW)
      get.mockResolvedValue(answer(online('别处写的', 4, PENDING)))
      controller.edit(written('我写的'))
      await pass(3000)
      unpublish.mockResolvedValue(failed(NETWORK))
      get.mockResolvedValueOnce(failed(NETWORK))
      await controller.act('unpublish', controller.state)

      serve(latest)
      window.dispatchEvent(new Event('online'))
      await pass(60_000)

      expect(save.mock.calls.map(([, version]) => version)).not.toContain(latest.version)
      expect(controller.state).toMatchObject({
        fields: written('我写的'),
        conflict: { theirs: { bodyMarkdown: '别处写的' } },
      })
    })

    it('等待审核时下线 / 窗口还不知道在等待审核：第一次就能下线，输入留着再存上', async () => {
      start(online('正文', 3))
      save.mockResolvedValueOnce(UNDER_REVIEW)
      get.mockResolvedValue(answer(online('正文', 3, PENDING)))
      unpublish.mockResolvedValue(answer(online('正文', 4, { status: 'unpublished' })))
      controller.edit(written('我写的'))

      expect(await controller.act('unpublish', controller.state)).toMatchObject({ ok: true })

      expect(unpublish.mock.calls).toEqual([[ID, 3]])
      expect(controller.state).toMatchObject({
        post: { status: 'unpublished' },
        failure: undefined,
        action: undefined,
        fields: written('我写的'),
      })
      await pass(3000)
      expect(save.mock.lastCall).toEqual([ID, 4, wrote('我写的')])
    })

    it('等待审核时下线 / 不知道在等待审核，提交的又是别处写的：能下线，之后请作者选', async () => {
      start(online('正文', 3))
      save.mockResolvedValueOnce(UNDER_REVIEW)
      get.mockResolvedValue(answer(online('别处写的', 4, PENDING)))
      const offline = online('别处写的', 5, { status: 'unpublished' })
      unpublish.mockResolvedValue(answer(offline))
      controller.edit(written('我写的'))

      expect(await controller.act('unpublish', controller.state)).toMatchObject({ ok: true })
      expect(unpublish.mock.calls).toEqual([[ID, 4]])
      serve(offline)
      await pass(3000)

      expect(save.mock.lastCall).toEqual([ID, 3, wrote('我写的')])
      expect(controller.state).toMatchObject({
        fields: written('我写的'),
        conflict: { theirs: { bodyMarkdown: '别处写的' } },
      })
    })

    it('等待审核时不能改 / 站长已退回而页面不知道：手动保存期间又写的也会自动保存', async () => {
      start(pending())
      const first = later<Awaited<ReturnType<AdminApi['save']>>>()
      save.mockReturnValueOnce(first.promise)
      controller.edit(written('我写的'))
      const saving = controller.flush()
      await pass(0)
      controller.edit(written('我写的更多'))
      first.answer(answer(post(4, written('我写的'), RETURNED)))
      await saving
      await pass(3000)

      expect(save.mock.calls[1]).toEqual([ID, 4, wrote('我写的更多')])
      expect(controller.state).toMatchObject({ phase: 'saved', dirty: false })
    })

    it.each([
      ['从没提交过', { review: null }],
      ['上次也被退回', RETURNED],
    ])('提交审核 / 提交的回音丢了，重读时已被退回（%s）：不再提交，原因还在', async (_, over) => {
      const from = post(3, written('正文'), over)
      start(from)
      if (from.review) showReason()
      readFirst(from)
      submit.mockResolvedValueOnce(failed(NETWORK)).mockResolvedValue(answer(pending()))
      get.mockResolvedValue(answer(post(3, written('正文'), { review: later2 })))

      expect(await controller.act('submit', controller.state)).toMatchObject({ ok: true })

      expect(submit).toHaveBeenCalledTimes(1)
      expect(controller.state).toMatchObject({ ...idle, post: { review: later2 } })
    })

    it.each([
      ['新文章', draft()],
      ['改过的已发布文章', post(3, written('正文'), { ...ONLINE, review: null })],
      ['下线的文章', post(3, written('正文'), { ...ONLINE, status: 'unpublished' as const })],
    ])('提交审核 / 提交的回音丢了，重读时%s已通过：不说提交失败', async (_, from) => {
      start(from)
      readFirst(from)
      submit
        .mockResolvedValueOnce(failed(NETWORK))
        .mockResolvedValue(failed({ kind: 'nothing_to_review' }))
      get.mockResolvedValue(answer(approved('正文', 4)))

      expect(await controller.act('submit', controller.state)).toMatchObject({ ok: true })

      expect(submit).toHaveBeenCalledTimes(1)
      expect(controller.state).toMatchObject({ ...idle, post: { status: 'published' } })
    })

    it.each([
      ['退回', post(3, written('正文'), { review: later2 })],
      ['通过', approved('正文', 4)],
    ])('提交审核 / 没确认的提交，联网后读到已%s：不再说没确认', async (_, latest) => {
      start(draft())
      readFirst(draft())
      submit.mockResolvedValue(failed(NETWORK))
      get.mockResolvedValueOnce(failed(NETWORK))
      await controller.act('submit', controller.state)
      const seen = controller.state
      get.mockResolvedValue(answer(latest))
      window.dispatchEvent(new Event('online'))
      await pass(0)
      expect(controller.state).toMatchObject({ ...idle, post: latest })

      // Agreed to before that was known: nothing is submitted over the reason.
      await controller.act('submit', seen)
      expect(submit).toHaveBeenCalledTimes(1)
    })

    const SEEN_BEFORE = [
      ['没见过审核', { review: null }],
      ['见过更早的一次退回', RETURNED],
    ] as const

    it.each(SEEN_BEFORE)(
      '提交审核 / 别处提交过又被退回，页面不知道（%s），改好后提交：先停下，看过原因再点才提交',
      async (_, over) => {
        start(post(3, written('正文'), over))
        if (over.review) showReason()
        save.mockResolvedValue(answer(post(4, written('改好'), { review: later2 })))
        get.mockResolvedValue(answer(post(4, written('改好'), { review: later2 })))
        submit.mockResolvedValue(answer(pending('改好', 4)))
        controller.edit(written('改好'))

        expect(await controller.act('submit', controller.state)).toMatchObject({ ok: false })
        expect(submit).not.toHaveBeenCalled()
        expect(controller.state).toMatchObject({
          ...idle,
          withheld: 'returned',
          refreshed: false,
          post: { version: 4, review: later2 },
        })

        showReason()
        expect(await controller.act('submit', controller.state)).toMatchObject({ ok: true })

        expect(controller.state.withheld).toBeUndefined()
        expect(submit.mock.calls).toEqual([[ID, 4]])
        expect(controller.state).toMatchObject({ ...idle, post: PENDING })
      },
    )

    it.each(SEEN_BEFORE)(
      '提交审核 / 同上（%s），请求丢了，联网后仍是那次退回：不当成已提交，再点真的提交',
      async (_, over) => {
        start(post(3, written('正文'), over))
        save.mockResolvedValue(answer(post(4, written('改好'), { review: later2 })))
        submit.mockResolvedValueOnce(failed(NETWORK)).mockResolvedValue(answer(pending('改好', 4)))
        controller.edit(written('改好'))
        await controller.flush()
        showReason()
        readFirst(post(4, written('改好'), { review: later2 }))
        get.mockResolvedValueOnce(failed(NETWORK))
        await controller.act('submit', controller.state)
        get.mockResolvedValue(answer(post(4, written('改好'), { review: later2 })))
        window.dispatchEvent(new Event('online'))
        await pass(0)
        expect(controller.state).toMatchObject({ unconfirmed: true, action: { unsure: true } })

        expect(await controller.act('submit', controller.state)).toMatchObject({ ok: true })

        expect(submit).toHaveBeenCalledTimes(2)
        expect(controller.state).toMatchObject({ ...idle, post: PENDING })
      },
    )

    it('提交审核 / 认出已被退回之后，看到原因再点提交：真的提交', async () => {
      start(draft())
      readFirst(draft())
      submit.mockResolvedValueOnce(failed(NETWORK)).mockResolvedValue(answer(pending()))
      get.mockResolvedValueOnce(failed(NETWORK))
      await controller.act('submit', controller.state)
      get.mockResolvedValue(answer(post(3, written('正文'), { review: later2 })))
      window.dispatchEvent(new Event('online'))
      await pass(0)
      showReason()

      expect(await controller.act('submit', controller.state)).toMatchObject({ ok: true })

      expect(submit).toHaveBeenCalledTimes(2)
      expect(controller.state).toMatchObject({ ...idle, post: PENDING })
    })

    it('提交审核 / 因版本不同被拒，读到别处那次的退回：不当成这次提交的结果', async () => {
      start(draft())
      readFirst(draft())
      submit.mockResolvedValue(conflict(5))
      get.mockResolvedValue(answer(post(5, written('正文'), { review: later2 })))

      expect(await controller.act('submit', controller.state)).toMatchObject({ ok: false })

      expect(controller.state).toMatchObject({ refreshed: true, post: { review: later2 } })
    })

    it.each(['马上重读', '联网后'])(
      '提交审核 / 只改了标签的已发布文章，回音丢了又已通过，%s认出来：不说提交失败',
      async (when) => {
        const tagged = { ...written('正文'), tags: ['新标签'] }
        const from = post(3, tagged, { ...ONLINE, review: null })
        start(from)
        readFirst(from)
        submit
          .mockResolvedValueOnce(failed(NETWORK))
          .mockResolvedValue(failed({ kind: 'nothing_to_review' }))
        if (when === '联网后') get.mockResolvedValueOnce(failed(NETWORK))
        // For readers only the tags changed, which leaves the time of the last update.
        const latest = post(4, tagged, { ...ONLINE, hasUnpublishedChanges: false, review: null })
        get.mockResolvedValue(answer(latest))
        const result = await controller.act('submit', controller.state)
        window.dispatchEvent(new Event('online'))
        await pass(0)

        expect(result.ok).toBe(when === '马上重读')
        expect(submit).toHaveBeenCalledTimes(1)
        expect(controller.state).toMatchObject({ ...idle, post: latest })
      },
    )

    it('提交审核 / 改回和读者看到的一样再提交：说没有要审核的修改，不当成已通过', async () => {
      start(online('改过的', 3))
      const back = answer(online('公开的', 4, { hasUnpublishedChanges: false }))
      save.mockResolvedValue(back)
      get.mockResolvedValue(back)
      submit.mockResolvedValue(failed({ kind: 'nothing_to_review' }))
      controller.edit(written('公开的'))

      expect(await controller.act('submit', controller.state)).toMatchObject({ ok: false })

      expect(controller.state.action?.failure).toEqual({ kind: 'nothing_to_review' })
    })

    it.each(['再点撤回', '联网'])(
      '撤回 / 撤回的请求丢了，站长随后通过，%s：不当成撤回了',
      async (next) => {
        start(pending())
        withdraw.mockResolvedValue(failed(NETWORK))
        get.mockResolvedValueOnce(failed(NETWORK))
        await controller.act('withdraw', controller.state)
        withdraw.mockResolvedValue(failed({ kind: 'not_under_review' }))
        get.mockResolvedValue(answer(approved('正文', 4)))

        if (next === '联网') {
          window.dispatchEvent(new Event('online'))
          await pass(0)
        } else {
          expect(await controller.act('withdraw', controller.state)).toMatchObject({ ok: false })
        }

        expect(withdraw).toHaveBeenCalledTimes(1)
        expect(controller.state).toMatchObject({
          refreshed: true,
          unconfirmed: false,
          action: undefined,
          post: { status: 'published' },
        })
      },
    )

    it('重复撤回 / 页面上就不在等待审核：由服务器回答，不当成撤回了', async () => {
      start(draft())
      withdraw.mockResolvedValue(failed({ kind: 'not_under_review' }))

      expect(await controller.act('withdraw', controller.state)).toMatchObject({ ok: false })

      expect(withdraw).toHaveBeenCalledTimes(1)
    })

    it('提交审核 / 页面以为在等待审核，读到已不在，提交的回音丢了又已被退回：不再提交', async () => {
      start(pending())
      readFirst(draft())
      submit.mockResolvedValue(failed(NETWORK))
      get.mockResolvedValue(answer(post(3, written('正文'), RETURNED)))

      expect(await controller.act('submit', controller.state)).toMatchObject({ ok: true })

      expect(submit).toHaveBeenCalledTimes(1)
    })

    it('重复撤回 / 页面一直没见到审核，别处改过又通过了：不盖掉别处写的，请作者选', async () => {
      start(draft())
      withdraw
        .mockResolvedValueOnce(failed({ kind: 'not_under_review' }))
        .mockResolvedValueOnce(conflict(5))
      const first = controller.act('withdraw', controller.state)
      controller.edit(written('我写的'))
      get.mockResolvedValueOnce(answer(draft('别处写的', 4)))
      await first
      serve(approved('别处写的', 5))
      await controller.act('withdraw', controller.state)
      await pass(3000)

      expect(save.mock.calls).toEqual([[ID, 3, wrote('我写的')]])
      expect(controller.state).toMatchObject({
        fields: written('我写的'),
        conflict: { theirs: { bodyMarkdown: '别处写的' } },
      })
    })

    it('撤回 / 先读到别处写的那一版：撤回还没回应时页面就换成它', async () => {
      start(pending())
      withdraw.mockResolvedValueOnce(conflict(4))
      get.mockResolvedValueOnce(failed(NETWORK))
      await controller.act('withdraw', controller.state)
      get.mockResolvedValue(answer(pending('别处写的', 4)))
      const sent = later<Awaited<ReturnType<AdminApi['withdraw']>>>()
      withdraw.mockReturnValueOnce(sent.promise)
      const withdrawing = controller.act('withdraw', controller.state)
      await pass(0)

      expect(onChange.mock.lastCall![0]).toMatchObject({ fields: written('别处写的') })
      sent.answer(answer(draft('别处写的', 4)))
      expect(await withdrawing).toMatchObject({ ok: true })
    })

    it('撤回 / 撤回的回音丢了，重读时已通过：不当成撤回了，也不再撤回', async () => {
      start(pending())
      withdraw.mockResolvedValue(failed(NETWORK))
      get.mockResolvedValue(answer(approved('正文', 4)))

      expect(await controller.act('withdraw', controller.state)).toMatchObject({ ok: false })

      expect(withdraw).toHaveBeenCalledTimes(1)
      expect(controller.state).toMatchObject({
        refreshed: true,
        unconfirmed: false,
        action: undefined,
      })
    })
  })
})

describe('站长的编辑页不变：恢复旧备份时有操作没完', () => {
  const ONLINE = { status: 'published', publicSlug: 'a', publicUpdatedAt: 'x' } as const
  const OLD: Backup = { ...written('旧备份'), baseVersion: 3, changedAt: '2026-12-27T13:00:00Z' }

  it('发布还没回应时恢复：之后照旧存在最新版本上', async () => {
    start(post(5, written('正文')))
    const sent = later<Awaited<ReturnType<AdminApi['publish']>>>()
    publish.mockReturnValue(sent.promise)
    const publishing = controller.act('publish', controller.state)
    await pass(0)
    controller.restore(OLD)
    sent.answer({ ok: true, data: post(6, written('正文'), ONLINE) })
    await publishing
    await pass(3000)

    expect(save.mock.calls).toEqual([[ID, 6, wrote('旧备份')]])
  })

  it('保存没收到回音时恢复：之后照旧存在最新版本上', async () => {
    start(post(5, written('正文')))
    save.mockResolvedValueOnce(failed({ kind: 'network' })).mockResolvedValueOnce(conflict(5))
    controller.edit(written('新写的'))
    await pass(3000)
    controller.restore(OLD)
    await pass(3000)

    expect(save.mock.calls.slice(1)).toEqual([
      [ID, 3, wrote('旧备份')],
      [ID, 5, wrote('旧备份')],
    ])
  })

  it('发布没确认时恢复：认出来之后照旧存在最新版本上', async () => {
    start(post(5, written('正文')))
    publish.mockResolvedValue(failed({ kind: 'network' }))
    get.mockResolvedValueOnce(failed({ kind: 'network' }))
    await controller.act('publish', controller.state)
    controller.restore(OLD)
    get.mockResolvedValue({ ok: true, data: post(6, written('正文'), ONLINE) })
    await pass(3000)

    expect(save.mock.calls).toEqual([[ID, 6, wrote('旧备份')]])
  })
})

describe('写请求的频率上限与每天新建草稿的上限', () => {
  const tooFast = (seconds: number) => failed({ kind: 'too_fast', seconds })
  const daily = (seconds: number) => failed({ kind: 'daily_draft_limit', limit: 50, seconds })
  const online = () => window.dispatchEvent(new Event('online'))
  function hide() {
    const state = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    state.mockRestore()
  }

  /** 甲 was refused; the server said to wait `seconds`. */
  async function limited(seconds: number) {
    start(post(1, written('')))
    save.mockResolvedValueOnce(tooFast(seconds))
    controller.edit(written('甲'))
    await pass(3000)
    expect(save).toHaveBeenCalledTimes(1)
  }

  it('写请求的频率上限 / 连续写：到时间前打字、切走、联网都不发，到时间后存一次最新的', async () => {
    await limited(40)
    expect(controller.state).toMatchObject({
      phase: 'failed',
      dirty: true,
      failure: { kind: 'too_fast', seconds: 40 },
    })

    for (let second = 0; second < 40; second += 1) {
      controller.edit(written(`甲${second}`))
      hide()
      online()
      await pass(1000)
    }
    await pass(999)
    expect(save).toHaveBeenCalledTimes(1)
    expect(controller.state).toMatchObject({
      fields: written('甲39'),
      failure: { kind: 'too_fast' },
    })
    await pass(1)

    expect(save).toHaveBeenCalledTimes(2)
    expect(save).toHaveBeenLastCalledWith(ID, 1, wrote('甲39'))
    expect(controller.state).toMatchObject({ phase: 'saved', dirty: false, failure: undefined })
    await pass(120_000)
    expect(save).toHaveBeenCalledTimes(2)
  })

  it('写请求的频率上限 / 连续写：Retry-After 为 0 时也等 1 秒', async () => {
    await limited(0)

    await pass(999)
    expect(save).toHaveBeenCalledTimes(1)
    await pass(1)
    expect(save).toHaveBeenCalledTimes(2)
  })

  it('写请求的频率上限 / 连续写：又被拒就再等那么久，不连着重试', async () => {
    await limited(10)
    save.mockResolvedValueOnce(tooFast(20))

    await pass(11_000)
    expect(save).toHaveBeenCalledTimes(2)
    await pass(20_999)
    expect(save).toHaveBeenCalledTimes(2)
    await pass(1)
    expect(save).toHaveBeenCalledTimes(3)
  })

  it('写请求的频率上限 / 连续写：作者点保存照发，成功后不再等，也不多存一次', async () => {
    await limited(40)

    expect(await controller.flush()).toBe(true)
    expect(save).toHaveBeenCalledTimes(2)
    await pass(60_000)
    expect(save).toHaveBeenCalledTimes(2)

    controller.edit(written('甲乙'))
    await pass(3000)
    expect(save).toHaveBeenCalledTimes(3)
  })

  it('写请求的频率上限 / 连续写：点保存途中接着打的字，成功后照常自动保存', async () => {
    await limited(40)
    const slow = later<Awaited<ReturnType<AdminApi['save']>>>()
    save.mockReturnValueOnce(slow.promise)
    const saving = controller.flush()
    await pass(0)
    controller.edit(written('甲乙'))
    slow.answer({ ok: true, data: post(2, written('甲')) })
    await saving
    await pass(3000)

    expect(save).toHaveBeenCalledTimes(3)
    expect(save).toHaveBeenLastCalledWith(ID, 2, wrote('甲乙'))
  })

  it('写请求的频率上限 / 连续写：点保存断网后联网，仍等到时间', async () => {
    await limited(40)
    save.mockResolvedValueOnce(failed({ kind: 'network' }))
    await controller.flush()
    online()
    controller.edit(written('甲乙'))
    await pass(40_999)
    expect(save).toHaveBeenCalledTimes(2)

    await pass(1)
    expect(save).toHaveBeenCalledTimes(3)
  })

  it('写请求的频率上限 / 连续写：被拒的请求还在路上时打的字，也等到时间', async () => {
    start(post(1, written('')))
    const slow = later<Awaited<ReturnType<AdminApi['save']>>>()
    save.mockReturnValueOnce(slow.promise)
    controller.edit(written('甲'))
    await pass(3000)
    controller.edit(written('甲乙'))
    await pass(3000)
    slow.answer(tooFast(40))
    await pass(40_999)
    expect(save).toHaveBeenCalledTimes(1)

    await pass(1)
    expect(save).toHaveBeenCalledTimes(2)
    expect(save).toHaveBeenLastCalledWith(ID, 1, wrote('甲乙'))
  })

  it('写请求的频率上限 / 连续写：到时间时在组字，组完再存', async () => {
    await limited(10)
    controller.setComposing(true)
    controller.edit(written('甲yi'))
    await pass(15_000)
    expect(save).toHaveBeenCalledTimes(1)

    controller.edit(written('甲乙'))
    controller.setComposing(false)
    await pass(0)
    expect(save).toHaveBeenCalledTimes(2)
    expect(save).toHaveBeenLastCalledWith(ID, 1, wrote('甲乙'))
  })

  it('写请求的频率上限 / 连续写：改回原样就不用存；再改又写明要等', async () => {
    await limited(40)
    controller.edit(written(''))
    expect(controller.state).toMatchObject({ phase: 'saved', failure: undefined })

    controller.edit(written('乙'))
    expect(controller.state).toMatchObject({ phase: 'failed', failure: { kind: 'too_fast' } })
    controller.edit(written(''))
    await pass(60_000)
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('写请求的频率上限 / 连续写：电脑睡过了时间，醒来打字照常自动保存', async () => {
    await limited(40)
    // The clock went on, the timers did not.
    vi.setSystemTime(Date.now() + 3_600_000)
    controller.edit(written('甲乙'))
    await pass(3000)

    expect(save).toHaveBeenCalledTimes(2)
    await pass(60_000)
    expect(save).toHaveBeenCalledTimes(2)
  })

  it('写请求的频率上限 / 离开页面后定时器不再触发，备份还在', async () => {
    setBackupScope('')
    start(post(1, written('')))
    const keeper = keepBackup({
      id: ID,
      read: () => controller.state,
      onAvailable: () => {},
    })
    onChange.mockImplementation(() => keeper.changed())
    save.mockResolvedValue(tooFast(40))
    controller.edit(written('甲'))
    await pass(3000)
    controller.edit(written('甲乙'))
    await pass(5000)
    expect(listBackups()).toMatchObject([{ id: ID, data: { bodyMarkdown: '甲乙' } }])

    keeper.close()
    controller.dispose()
    await pass(120_000)

    expect(save).toHaveBeenCalledTimes(1)
    expect(listBackups()).toMatchObject([{ id: ID, data: { bodyMarkdown: '甲乙' } }])
  })

  it('写请求的频率上限 / 发布太快：不自己重发，改的字也等到时间再存', async () => {
    start(post(1, written('正文')))
    publish.mockResolvedValue(tooFast(40))
    await controller.act('publish', controller.state)
    expect(controller.state).toMatchObject({
      failure: undefined,
      action: { kind: 'publish', failure: { kind: 'too_fast', seconds: 40 } },
    })

    controller.edit(written('正文续'))
    await pass(40_999)
    expect(save).not.toHaveBeenCalled()
    expect(controller.state.failure).toBeUndefined()
    await pass(1)

    expect(save).toHaveBeenCalledTimes(1)
    expect(publish).toHaveBeenCalledTimes(1)
    // Saved by now, but still not published.
    expect(controller.state).toMatchObject({
      phase: 'saved',
      action: { kind: 'publish', failure: { kind: 'too_fast' } },
    })
  })

  it.each(['publish', 'unpublish'] as const)(
    '写请求的频率上限 / 有没保存的字时 %s：存不上就没做成，自动保存以后也还写着',
    async (kind) => {
      start(post(1, written('正文'), { status: 'published', publicSlug: 'a' }))
      save.mockResolvedValueOnce(tooFast(40))
      controller.edit(written('正文续'))

      const result = await controller.act(kind, controller.state)

      const notDone = { kind, failure: { kind: 'too_fast', seconds: 40 }, unsure: false }
      expect(result).toEqual(tooFast(40))
      expect(controller.state).toMatchObject({
        phase: 'failed',
        failure: { kind: 'too_fast', seconds: 40 },
        action: notDone,
      })
      // Hidden with nothing to save, and back with something: the save was refused too.
      controller.edit(written('正文'))
      expect(controller.state.failure).toBeUndefined()
      controller.edit(written('正文再续'))
      expect(controller.state.failure).toMatchObject({ kind: 'too_fast' })
      await pass(40_999)
      expect(save).toHaveBeenCalledTimes(1)
      await pass(1)

      expect(save).toHaveBeenCalledTimes(2)
      expect(publish).not.toHaveBeenCalled()
      expect(unpublish).not.toHaveBeenCalled()
      expect(controller.state).toMatchObject({ phase: 'saved', action: notDone })
    },
  )

  it('每天新建草稿的上限 / 没建过就点发布：写明没发布，到时间后只存不发', async () => {
    start(null)
    create.mockResolvedValueOnce(daily(3600))
    controller.edit(written('新的一篇'))

    await controller.act('publish', controller.state)
    await pass(3_601_000)

    expect(create).toHaveBeenCalledTimes(2)
    expect(publish).not.toHaveBeenCalled()
    expect(controller.state).toMatchObject({
      phase: 'saved',
      action: { kind: 'publish', failure: { kind: 'daily_draft_limit', limit: 50 } },
    })
  })

  it('每天新建草稿的上限 / 反复新建再删除：恢复前不重试，到时间后建一次，输入都在', async () => {
    start(null)
    create.mockResolvedValueOnce(daily(7200))
    controller.edit(written('新的一篇'))
    await pass(3000)
    controller.edit(written('新的一篇续'))
    hide()
    online()
    await pass(7_200_999)
    expect(create).toHaveBeenCalledTimes(1)
    expect(controller.state).toMatchObject({
      phase: 'failed',
      dirty: true,
      post: null,
      fields: written('新的一篇续'),
      failure: { kind: 'daily_draft_limit', limit: 50 },
    })
    await pass(1)

    expect(create).toHaveBeenCalledTimes(2)
    expect(create).toHaveBeenLastCalledWith(ID, wrote('新的一篇续'))
    expect(controller.state).toMatchObject({ phase: 'saved', dirty: false })
  })

  // What a writer submits and what the server makes wait, together (post-review, update-guest-limits).
  const answered = (data: AdminPost) => ({ ok: true, data }) as const
  const review = (state: 'pending' | 'returned') => ({
    review: {
      state,
      submittedAt: '2027-01-01T01:02:03Z',
      reason: state === 'returned' ? '请注明出处' : null,
    },
  })
  const kinds = [
    ['submit', submit, {}],
    ['withdraw', withdraw, review('pending')],
  ] as const

  it.each(kinds)(
    '写请求的频率上限 / %s 太快：不自己重发，说明在自动保存以后也还在',
    async (kind, call, before) => {
      start(post(1, written('正文'), before))
      call.mockResolvedValue(tooFast(40))

      expect(await controller.act(kind, controller.state)).toEqual(tooFast(40))
      await pass(120_000)

      expect(call).toHaveBeenCalledTimes(1)
      expect(save).not.toHaveBeenCalled()
      expect(controller.state).toMatchObject({
        unconfirmed: false,
        action: { kind, failure: { kind: 'too_fast', seconds: 40 }, unsure: false },
      })
    },
  )

  it.each(kinds)(
    '写请求的频率上限 / %s 没有回音，再发一次又太快：不说没做成，到时间后读到结果',
    async (kind, call, before) => {
      start(post(1, written('正文'), before))
      call.mockResolvedValueOnce(failed({ kind: 'network' })).mockResolvedValueOnce(tooFast(40))

      await controller.act(kind, controller.state)

      expect(call).toHaveBeenCalledTimes(2)
      expect(controller.state).toMatchObject({ unconfirmed: true, action: { kind, unsure: true } })

      // the first had arrived after all
      const after = kind === 'submit' ? review('pending') : { review: null }
      get.mockResolvedValue(answered(post(1, written('正文'), after)))
      await pass(40_999)
      expect(controller.state.unconfirmed).toBe(true)
      await pass(1)

      expect(call).toHaveBeenCalledTimes(2)
      expect(controller.state).toMatchObject({
        unconfirmed: false,
        action: undefined,
        post: after,
      })
    },
  )

  it('写请求的频率上限 / 等待审核时：还有没保存的字也不到时间就去存', async () => {
    start(post(1, written('正文')))
    save.mockResolvedValueOnce(tooFast(40))
    controller.edit(written('我写的'))
    await pass(3000)
    get.mockResolvedValue(answered(post(1, written('正文'), review('pending'))))
    save.mockResolvedValue(failed({ kind: 'under_review' }))
    await pass(41_000)
    expect(save).toHaveBeenCalledTimes(2)
    await pass(300_000)

    // found waiting for the site owner by then, it takes no save
    expect(save).toHaveBeenCalledTimes(2)
    expect(controller.state).toMatchObject({
      dirty: true,
      fields: written('我写的'),
      post: review('pending'),
    })
  })

  it('写请求的频率上限 / 另存为新草稿太快：不自己重来', async () => {
    start(post(1, written('原样')))
    save.mockResolvedValue(failed({ kind: 'not_found' }))
    controller.edit(written('甲'))
    await pass(3000)
    create.mockResolvedValue(tooFast(40))

    expect(await controller.saveAsNew()).toBe(false)
    await pass(120_000)

    expect(create).toHaveBeenCalledTimes(1)
    expect(controller.state).toMatchObject({
      gone: true,
      fields: written('甲'),
      failure: { kind: 'too_fast', seconds: 40 },
    })
  })
})
