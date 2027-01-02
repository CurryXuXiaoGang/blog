// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAdminApi, type PostFields, type PostInputFields } from './admin-api'

const AUTH = 'https://curryxu.com'
const SITE = 'http://blog.test'
const ID = '00000000-0000-4000-8000-000000000001'
const FIELDS: PostFields = {
  title: '标题',
  summary: '摘要',
  slug: 'a',
  bodyMarkdown: '正文',
  tags: ['示例'],
  language: 'en',
}
const POST = { id: ID, version: 2, status: 'draft', ...FIELDS }

function json(status: number, body: unknown = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

const problem = (status: number, code?: string, extra: object = {}) =>
  json(status, { status, ...(code ? { code } : {}), ...extra })

/** Requests sent to the API and to the renewal endpoint, each answered in turn. */
let requests: Request[]
let renewals: string[]

function answer(api: (() => Response)[], refresh: () => Response = () => json(200)) {
  vi.stubGlobal('fetch', async (input: Request | string) => {
    if (typeof input === 'string') {
      renewals.push(input)
      return refresh()
    }
    requests.push(input)
    // The last answer repeats.
    return (api.length > 1 ? api.shift()! : api[0]!)()
  })
}

beforeEach(() => {
  requests = []
  renewals = []
  // A browser resolves `/api/...` against the page; Node's Request needs to be told the site.
  const NodeRequest = Request
  vi.stubGlobal(
    'Request',
    class extends NodeRequest {
      constructor(input: string, init?: RequestInit) {
        super(new URL(input, SITE), init)
      }
    },
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const api = createAdminApi(AUTH)
const failed = (failure: object) => ({ ok: false, failure })
const expired = () => problem(401, 'unauthenticated')

describe('上线期间新旧版本混用仍能写作', () => {
  it('回应里没有语言 / 照样没有，不补成中文', async () => {
    const unsaid: Partial<typeof POST> = { ...POST }
    delete unsaid.language
    answer([() => json(200, unsaid)])
    const result = await api.get(ID)

    expect(result).toEqual({ ok: true, data: unsaid })
    expect(result.ok && 'language' in result.data).toBe(false)
  })

  it('语言放在请求体里，没给就不带', async () => {
    const unsaid: PostInputFields = { ...FIELDS }
    delete unsaid.language
    answer([() => json(200, POST)])
    await api.save(ID, 2, FIELDS)
    await api.save(ID, 2, unsaid)
    const bodies = (await Promise.all(requests.map((each) => each.json()))) as object[]

    expect(bodies[0]).toMatchObject({ language: 'en' })
    expect(bodies[1]).not.toHaveProperty('language')
  })
})

describe('按文章状态提供操作', () => {
  it('八个操作各发到自己的接口', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout')
    answer([() => json(200, POST)])

    await api.list(3)
    await api.create(ID, FIELDS)
    await api.get(ID)
    await api.save(ID, 2, FIELDS)
    await api.publish(ID, 2)
    await api.unpublish(ID, 2)
    await api.discard(ID, 2)
    await api.remove(ID, 2)

    const posts = `${SITE}/api/v1/admin/posts`
    expect(requests.map((request) => `${request.method} ${request.url}`)).toEqual([
      `GET ${posts}?page=3&page_size=10`,
      `POST ${posts}`,
      `GET ${posts}/${ID}`,
      `PUT ${posts}/${ID}`,
      `POST ${posts}/${ID}/publish`,
      `POST ${posts}/${ID}/unpublish`,
      `POST ${posts}/${ID}/discard`,
      `POST ${posts}/${ID}/delete`,
    ])
    await expect(requests[1]!.json()).resolves.toEqual({ id: ID, ...FIELDS })
    await expect(requests[3]!.json()).resolves.toEqual({ version: 2, ...FIELDS })
    await expect(requests[4]!.json()).resolves.toEqual({ version: 2 })
    expect(timeout.mock.calls).toEqual(Array(8).fill([10000]))
  })

  it('提交审核、撤回各发到自己的接口，只带版本号', async () => {
    const review = { state: 'pending', submittedAt: '2027-01-01T01:02:03Z', reason: null }
    answer([() => json(200, { ...POST, review }), () => json(200, { ...POST, review: null })])

    await expect(api.submit(ID, 2)).resolves.toEqual({ ok: true, data: { ...POST, review } })
    await expect(api.withdraw(ID, 2)).resolves.toMatchObject({ ok: true, data: { review: null } })

    expect(requests.map((request) => `${request.method} ${request.url}`)).toEqual([
      `POST ${SITE}/api/v1/admin/posts/${ID}/submit`,
      `POST ${SITE}/api/v1/admin/posts/${ID}/withdraw`,
    ])
    await expect(requests[0]!.json()).resolves.toEqual({ version: 2 })
    await expect(requests[1]!.json()).resolves.toEqual({ version: 2 })
  })

  it('成功带回接口的数据', async () => {
    answer([() => json(200, POST)])

    await expect(api.get(ID)).resolves.toEqual({ ok: true, data: POST })
  })
})

describe('写作页面静默续期', () => {
  it('静默续期_成功后重发一次', async () => {
    answer([expired, () => json(200, POST)])

    await expect(api.save(ID, 2, FIELDS)).resolves.toEqual({ ok: true, data: POST })

    expect(renewals).toEqual([`${AUTH}/api/auth/refresh`])
    expect(requests).toHaveLength(2)
    await expect(requests[1]!.json()).resolves.toEqual({ version: 2, ...FIELDS })
  })

  it('静默续期_仍401返回still_unauthenticated且只续期一次', async () => {
    answer([expired])

    await expect(api.list(1)).resolves.toEqual(failed({ kind: 'still_unauthenticated' }))

    expect(renewals).toHaveLength(1)
    expect(requests).toHaveLength(2)
  })

  it.each([
    ['续期成功', 200, true],
    ['续期后仍 401', 200, false],
    ['续期被拒绝', 401, false],
  ] as const)('静默续期_401在别的请求续期完之后才到_不再续期（%s）', async (_, status, then) => {
    let release!: () => void
    const late = new Promise<void>((resolve) => (release = resolve))
    let sent = 0
    vi.stubGlobal('fetch', async (input: Request | string) => {
      if (typeof input === 'string') {
        renewals.push(input)
        return json(status)
      }
      const nth = ++sent
      // The second request left before the renewal and hears back only after it.
      if (nth === 2) await late
      return nth <= 2 || !then ? expired() : json(200, POST)
    })

    const first = api.get(ID)
    const second = api.get(ID)
    await first
    release()

    expect((await second).ok).toBe(then)
    expect(renewals).toHaveLength(1)
  })

  it('静默续期_续期之后才发出的请求401时照常再续期', async () => {
    answer([expired, () => json(200, POST), expired, () => json(200, POST)])

    await api.get(ID)
    await api.get(ID)

    expect(renewals).toHaveLength(2)
  })

  it('静默续期_两个并发401共用一次续期', async () => {
    answer([expired, expired, () => json(200, POST)])

    const results = await Promise.all([api.get(ID), api.get(ID)])

    expect(results.map((result) => result.ok)).toEqual([true, true])
    expect(renewals).toHaveLength(1)
    expect(requests).toHaveLength(4)
  })

  it.each([
    [401, 'login_required'],
    [503, 'auth_unavailable'],
  ])('续期返回 %i 时不重发,归为 %s', async (status, kind) => {
    answer([expired], () => json(status))

    await expect(api.save(ID, 2, FIELDS)).resolves.toEqual(failed({ kind }))

    expect(requests).toHaveLength(1)
  })

  it('续期抛错归为 auth_unavailable', async () => {
    answer([expired], () => {
      throw new TypeError('Failed to fetch')
    })

    await expect(api.get(ID)).resolves.toEqual(failed({ kind: 'auth_unavailable' }))
  })
})

describe('接口结果归类', () => {
  const current = { version: 5, savedAt: '2026-12-28T01:02:03Z', status: 'published' }
  const errors = [{ field: 'slug', code: 'slug_taken', message: '这个地址已被使用' }]

  it.each<[string, () => Response, object]>([
    [
      '未过两步验证时给链接_403 mfa_required',
      () => problem(403, 'mfa_required'),
      { kind: 'mfa_required' },
    ],
    ['身份不够时的页面_403 not_author', () => problem(403, 'not_author'), { kind: 'not_author' }],
    [
      '保存状态与错误提示_403 origin_not_allowed',
      () => problem(403, 'origin_not_allowed'),
      { kind: 'server', status: 403 },
    ],
    [
      '身份无法确认时可重试_503 auth_unavailable',
      () => problem(503, 'auth_unavailable'),
      { kind: 'auth_unavailable' },
    ],
    ['保存状态与错误提示_503 无 code', () => problem(503), { kind: 'server', status: 503 }],
    ['保存状态与错误提示_500', () => problem(500), { kind: 'server', status: 500 }],
    [
      '保存状态与错误提示_转发失败的 502 纯文本',
      () => new Response('Bad Gateway', { status: 502 }),
      { kind: 'server', status: 502 },
    ],
    [
      '正在编辑的草稿已被删除_404 not_found',
      () => problem(404, 'not_found'),
      { kind: 'not_found' },
    ],
    ['保存状态与错误提示_404 无 code', () => problem(404), { kind: 'server', status: 404 }],
    [
      '两处修改的冲突处理_409 version_conflict',
      () => problem(409, 'version_conflict', { current }),
      { kind: 'conflict', ...current },
    ],
    [
      '按文章状态提供操作_409 not_published',
      () => problem(409, 'not_published'),
      { kind: 'not_published' },
    ],
    ['删除草稿的结果处理_409 not_draft', () => problem(409, 'not_draft'), { kind: 'not_draft' }],
    [
      '新建重试不产生重复草稿_409 id_in_use',
      () => problem(409, 'id_in_use'),
      { kind: 'id_in_use' },
    ],
    [
      '草稿数量上限_409 draft_limit',
      () => problem(409, 'draft_limit', { params: { limit: 100 } }),
      { kind: 'draft_limit', limit: 100 },
    ],
    [
      '提交次数上限_409 pending_limit',
      () => problem(409, 'pending_limit', { params: { limit: 3 } }),
      { kind: 'pending_limit', limit: 3 },
    ],
    [
      '提交次数上限_409 缺 params',
      () => problem(409, 'pending_limit'),
      { kind: 'server', status: 409 },
    ],
    [
      '提交次数上限_429 submit_limit',
      () => problem(429, 'submit_limit', { params: { limit: 10 }, retryAfterSeconds: 60 }),
      { kind: 'submit_limit', limit: 10, until: 1_798_380_060_000 },
    ],
    [
      '提交次数上限_429 没说还要等多久',
      () => problem(429, 'submit_limit', { params: { limit: 10 } }),
      { kind: 'submit_limit', limit: 10 },
    ],
    [
      '提交次数上限_429 缺 params',
      () => problem(429, 'submit_limit'),
      { kind: 'server', status: 429 },
    ],
    [
      '资料修改的次数_429 profile_limit',
      () => problem(429, 'profile_limit', { params: { limit: 10 }, retryAfterSeconds: 60 }),
      { kind: 'profile_limit', limit: 10, until: 1_798_380_060_000 },
    ],
    [
      '资料修改的次数_429 没说还要等多久',
      () => problem(429, 'profile_limit', { params: { limit: 10 } }),
      { kind: 'profile_limit', limit: 10 },
    ],
    [
      '资料修改的次数_429 缺 params',
      () => problem(429, 'profile_limit'),
      { kind: 'server', status: 429 },
    ],
    [
      '等待审核时不能改_409 under_review',
      () => problem(409, 'under_review'),
      { kind: 'under_review' },
    ],
    [
      '等待审核时不能改_409 not_under_review',
      () => problem(409, 'not_under_review'),
      { kind: 'not_under_review' },
    ],
    [
      '提交审核_409 nothing_to_review',
      () => problem(409, 'nothing_to_review'),
      { kind: 'nothing_to_review' },
    ],
    [
      '提交审核_409 owner_publishes',
      () => problem(409, 'owner_publishes'),
      { kind: 'owner_publishes' },
    ],
    [
      '发布与更新_403 review_required',
      () => problem(403, 'review_required'),
      { kind: 'review_required' },
    ],
    [
      '每天新建草稿的上限_429 daily_draft_limit',
      () => problem(429, 'daily_draft_limit', { params: { limit: 50 }, retryAfterSeconds: 3600 }),
      { kind: 'daily_draft_limit', limit: 50, seconds: 3600 },
    ],
    [
      '写请求的频率上限_429 too_fast',
      () => problem(429, 'too_fast', { retryAfterSeconds: 40 }),
      { kind: 'too_fast', seconds: 40 },
    ],
    [
      '写请求的频率上限_429 too_fast 的 0 秒不当成没说',
      () => problem(429, 'too_fast', { retryAfterSeconds: 0 }),
      { kind: 'too_fast', seconds: 0 },
    ],
    [
      '写请求的频率上限_429 too_fast 只有 Retry-After',
      () =>
        new Response(JSON.stringify({ code: 'too_fast' }), {
          status: 429,
          headers: { 'Content-Type': 'application/json', 'Retry-After': '7' },
        }),
      { kind: 'too_fast', seconds: 7 },
    ],
    [
      '写请求的频率上限_429 too_fast 没说多久',
      () => problem(429, 'too_fast'),
      { kind: 'too_fast', seconds: 60 },
    ],
    [
      '同时进行的写请求上限_429 leave_busy',
      () => problem(429, 'leave_busy', { retryAfterSeconds: 5 }),
      { kind: 'leave_busy' },
    ],
    [
      '正在编辑的草稿已被删除_410 post_deleted',
      () => problem(410, 'post_deleted'),
      { kind: 'deleted' },
    ],
    [
      '保存状态与错误提示_400 validation_failed',
      () => problem(400, 'validation_failed', { errors }),
      { kind: 'validation', errors },
    ],
    [
      '保存状态与错误提示_400 slug_taken',
      () => problem(400, 'slug_taken', { errors }),
      { kind: 'validation', errors },
    ],
    ['保存状态与错误提示_400 无 code', () => problem(400), { kind: 'server', status: 400 }],
    ['保存状态与错误提示_413', () => problem(413), { kind: 'too_large' }],
    [
      '请求体先收完再处理_408 当作网络慢',
      () => problem(408, 'request_timeout'),
      { kind: 'network' },
    ],
  ])('%s', async (_, response, failure) => {
    vi.spyOn(Date, 'now').mockReturnValue(1_798_380_000_000)
    answer([response])

    await expect(api.save(ID, 2, FIELDS)).resolves.toEqual(failed(failure))

    expect(renewals).toEqual([])
  })

  it.each<[string, () => Response]>([
    [
      '请求发不出去',
      () => {
        throw new TypeError('Failed to fetch')
      },
    ],
    [
      '超时',
      () => {
        throw new DOMException('timed out', 'TimeoutError')
      },
    ],
    [
      '成功响应没收全',
      () => new Response('{"id":', { headers: { 'Content-Type': 'application/json' } }),
    ],
  ])('保存状态与错误提示_网络错误_%s', async (_, response) => {
    answer([response])

    await expect(api.save(ID, 2, FIELDS)).resolves.toEqual(failed({ kind: 'network' }))
  })
})

describe('新建重试不产生重复草稿', () => {
  it.each([
    [201, false],
    [200, true],
  ])('create 的 %i 得 existing=%s', async (status, existing) => {
    answer([() => json(status, POST)])

    await expect(api.create(ID, FIELDS)).resolves.toEqual({
      ok: true,
      data: { ...POST, existing },
    })
  })
})

describe('删除草稿的结果处理', () => {
  it('remove 的 204 为成功', async () => {
    answer([() => new Response(null, { status: 204 })])

    await expect(api.remove(ID, 2)).resolves.toMatchObject({ ok: true })
  })

  it('remove 的 409 not_draft', async () => {
    answer([() => problem(409, 'not_draft')])

    await expect(api.remove(ID, 2)).resolves.toEqual(failed({ kind: 'not_draft' }))
  })
})

describe('上传图片', () => {
  const blob = new Blob(['x'])
  const media = { id: ID, url: '/media/a.jpg' }

  it('按字节 PUT 到图片编号，超时 60 秒', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout')
    answer([() => json(201, media)])

    await expect(api.uploadImage(ID, blob)).resolves.toEqual({ ok: true, data: media })

    const [request] = requests
    expect(`${request!.method} ${request!.url}`).toBe(`PUT ${SITE}/api/v1/admin/media/${ID}`)
    expect(request!.headers.get('Content-Type')).toBe('application/octet-stream')
    expect(await request!.text()).toBe('x')
    expect(timeout).toHaveBeenCalledWith(60000)
  })

  it.each([
    [429, 'daily_limit', { detail: '今天已传满', params: { limit: 50 } }, 'daily_limit'],
    [
      409,
      'storage_full',
      { detail: '图片已用', params: { usedBytes: 2136746230 } },
      'storage_full',
    ],
    [409, 'id_in_use', { detail: '该编号已被使用' }, 'id_in_use'],
    [410, 'media_gone', { detail: '这张图片已经找不回' }, 'media_gone'],
    [413, undefined, { detail: '提交的内容过大' }, 'too_large'],
    // an API from before the codes: still refused, and worded as the general line
    [429, undefined, { detail: '今天已传满' }, ''],
  ])('服务器原因用界面语言 / 上传 %i %s：带出代号与数字', async (status, code, extra, expected) => {
    answer([() => problem(status, code, extra)])

    // 当天张数用完时后面的也传不了
    const stops = status === 429 ? { stops: true } : {}
    const params = 'params' in extra ? { params: extra.params } : {}
    await expect(api.uploadImage(ID, blob)).resolves.toStrictEqual(
      failed({ kind: 'refused', code: expected, ...params, ...stops }),
    )
  })

  it('服务器原因用界面语言 / 校验错误带出那一条的代号', async () => {
    const errors = [{ field: 'file', code: 'corrupt', message: '图片已损坏' }]
    answer([() => problem(400, 'validation_failed', { detail: '提交的内容不符合要求', errors })])

    await expect(api.uploadImage(ID, blob)).resolves.toEqual(
      failed({ kind: 'refused', code: 'corrupt' }),
    )
  })

  it('服务器原因用界面语言 / 存储不可用带出代号', async () => {
    const detail = '图片存储暂时不可用'
    answer([() => problem(503, 'storage_unavailable', { detail })])

    await expect(api.uploadImage(ID, blob)).resolves.toEqual(
      failed({ kind: 'refused', code: 'storage_unavailable' }),
    )
  })

  it.each([500, 503])('其他错误 %i 不带出接口原文', async (status) => {
    answer([() => problem(status, undefined, { detail: 'Internal server error' })])

    await expect(api.uploadImage(ID, blob)).resolves.toEqual(failed({ kind: 'server', status }))
  })

  it('别人传图不挡住站长 / 同一个人同时传两张：带出代号，后面的照常传', async () => {
    answer([() => problem(429, 'upload_busy', { retryAfterSeconds: 5 })])

    await expect(api.uploadImage(ID, blob)).resolves.toStrictEqual(
      failed({ kind: 'refused', code: 'upload_busy' }),
    )
  })

  it('写请求的频率上限 / 上传得 429 too_fast', async () => {
    answer([() => problem(429, 'too_fast', { retryAfterSeconds: 40 })])

    await expect(api.uploadImage(ID, blob)).resolves.toStrictEqual(
      failed({ kind: 'too_fast', seconds: 40 }),
    )
  })

  it('别人传图不挡住站长 / 传得太慢：后端回 408', async () => {
    answer([() => problem(408, 'upload_timeout', { detail: '网速太慢，超时了' })])

    await expect(api.uploadImage(ID, blob)).resolves.toStrictEqual(
      failed({ kind: 'refused', code: 'upload_timeout' }),
    )
  })

  it('登录过期先续期再传一次', async () => {
    answer([expired, () => json(201, media)])

    await expect(api.uploadImage(ID, blob)).resolves.toEqual({ ok: true, data: media })
    expect(renewals).toHaveLength(1)
    expect(await requests[1]!.text()).toBe('x')
  })

  it('连不上与超时分开', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('offline')
    })
    await expect(api.uploadImage(ID, blob)).resolves.toEqual(failed({ kind: 'network' }))

    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(AbortSignal.abort())
    await expect(api.uploadImage(ID, blob)).resolves.toEqual(failed({ kind: 'timeout' }))
  })

  it('读图片列表', async () => {
    answer([() => json(200, { items: [] })])

    await api.images(2)
    await api.images(1, 1)

    expect(requests.map((request) => request.url)).toEqual([
      `${SITE}/api/v1/admin/media?page=2&page_size=10`,
      `${SITE}/api/v1/admin/media?page=1&page_size=1`,
    ])
  })

  it('删除与恢复各发到自己的接口', async () => {
    answer([() => new Response(null, { status: 204 }), () => json(200, { id: ID })])

    await expect(api.removeImage(ID)).resolves.toEqual({ ok: true, data: null })
    await expect(api.restoreImage(ID)).resolves.toEqual({ ok: true, data: { id: ID } })

    const media = `${SITE}/api/v1/admin/media/${ID}`
    expect(requests.map((request) => `${request.method} ${request.url}`)).toEqual([
      `POST ${media}/delete`,
      `POST ${media}/restore`,
    ])
  })

  it('别人删图不挡住站长 / 等太久就放弃：页面等 20 秒，比后端长', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout')
    answer([() => json(200, { id: ID })])

    await api.removeImage(ID)
    await api.restoreImage(ID)

    expect(timeout.mock.calls).toEqual([[20000], [20000]])
  })

  it('写请求的频率上限 / 删除与恢复得 429 too_fast', async () => {
    answer([() => problem(429, 'too_fast', { retryAfterSeconds: 40 })])
    const limited = failed({ kind: 'too_fast', seconds: 40 })

    await expect(api.removeImage(ID)).resolves.toEqual(limited)
    await expect(api.restoreImage(ID)).resolves.toEqual(limited)
  })

  it('找不回的图片带出接口的原因', async () => {
    answer([() => problem(410, 'media_gone', { detail: '这张图片已经找不回' })])

    await expect(api.restoreImage(ID)).resolves.toEqual(
      failed({ kind: 'refused', code: 'media_gone' }),
    )
  })
})

describe('用过的标签只给作者', () => {
  it('tags 读自己的接口', async () => {
    answer([() => json(200, { items: ['示例'] })])

    await expect(api.tags()).resolves.toEqual({ ok: true, data: { items: ['示例'] } })

    expect(requests.map((request) => `${request.method} ${request.url}`)).toEqual([
      `GET ${SITE}/api/v1/admin/tags`,
    ])
  })

  it('列表读不到_旧接口的 404 是失败结果', async () => {
    answer([() => problem(404)])

    await expect(api.tags()).resolves.toEqual(failed({ kind: 'server', status: 404 }))
  })
})

describe('本机备份按账号分开', () => {
  it('me 读自己的账号', async () => {
    const me = { isOwner: false, backupScope: '0123456789abcdef' }
    answer([() => json(200, me)])

    await expect(api.me()).resolves.toEqual({ ok: true, data: me })

    expect(requests.map((request) => `${request.method} ${request.url}`)).toEqual([
      `GET ${SITE}/api/v1/admin/me`,
    ])
  })
})

describe('维护自己的资料', () => {
  const PROFILE = { handle: 'linyi', name: '林一', bio: '' }

  it('维护自己的资料 / 读与写走同源接口', async () => {
    answer([() => json(200, PROFILE)])
    expect(await api.profile()).toEqual({ ok: true, data: PROFILE })
    expect(await api.saveProfile({ name: '林二', bio: '简介' })).toEqual({
      ok: true,
      data: PROFILE,
    })

    expect(requests.map((r) => [r.method, new URL(r.url).pathname])).toEqual([
      ['GET', '/api/v1/admin/profile'],
      ['PUT', '/api/v1/admin/profile'],
    ])
    expect(await requests[1]!.json()).toEqual({ name: '林二', bio: '简介' })
  })

  it.each(['profiles_off', 'profile_missing'])('维护自己的资料 / 404 %s', async (code) => {
    answer([() => problem(404, code)])
    expect(await api.profile()).toEqual(failed({ kind: code }))
  })
})

describe('退出写作与导出', () => {
  it('导出自己的内容__状态接口登录过期时续期再问', async () => {
    const data = { isOwner: false, retryAfterSeconds: 0, imagesAvailable: true }
    answer([expired, () => json(200, data)])

    expect(await api.myData()).toEqual({ ok: true, data })
    expect(renewals).toHaveLength(1)
    expect(new URL(requests[0]!.url).pathname).toBe('/api/v1/admin/my-data')
  })

  it.each([true, false])('退出写作__请求带选择与确认（keepPublished=%s）', async (keep) => {
    answer([() => new Response(null, { status: 204 })])

    expect((await api.leave(keep)).ok).toBe(true)
    expect(new URL(requests[0]!.url).pathname).toBe('/api/v1/admin/my-data/leave')
    expect(await requests[0]!.json()).toEqual({ keepPublished: keep, confirm: true })
  })
})

describe('开放写作的答复', () => {
  const START = {
    name: '林一',
    handle: 'linyi',
    bio: '',
    guidelinesVersion: '2027-01-01',
    agreed: true,
  }

  it.each([
    [403, 'not_started', {}, { kind: 'not_started' }],
    [403, 'writing_paused', {}, { kind: 'writing_paused' }],
    [
      403,
      'writing_stopped',
      { params: { stoppedAt: 1799129002, canLeave: 1 } },
      { kind: 'writing_stopped', stoppedAt: 1799129002, canLeave: true },
    ],
    [
      403,
      'writing_stopped',
      { params: { stoppedAt: 1799129002, canLeave: 0 } },
      { kind: 'writing_stopped', stoppedAt: 1799129002, canLeave: false },
    ],
    [409, 'guidelines_changed', {}, { kind: 'guidelines_changed' }],
    [409, 'writers_full', {}, { kind: 'writers_full' }],
    [409, 'owner_writes', {}, { kind: 'owner_writes' }],
    [429, 'start_limit', { retryAfterSeconds: 7201 }, { kind: 'start_limit', seconds: 7201 }],
  ] as const)('开始写作 / %i %s 认得出来', async (status, code, extra, failure) => {
    answer([() => problem(status, code, extra)])

    expect(await api.startWriting(START)).toEqual(failed(failure))
  })

  it.each([[201], [200]])('开始写作 / %i 都是成功，请求体是那五项', async (status) => {
    answer([() => json(status, { name: '林一', handle: 'linyi', bio: '' })])

    expect(await api.startWriting(START)).toMatchObject({ ok: true })
    expect(new URL(requests[0]!.url).pathname).toBe('/api/v1/me/writing')
    expect(new URL(requests[0]!.url).search).toBe('')
    expect(await requests[0]!.json()).toEqual(START)
  })

  it('开始写作 / 现在的守则版本从开关接口读', async () => {
    answer([() => json(200, { guidelinesVersion: '2027-02-02' })])

    expect(await api.openWriting()).toEqual({ ok: true, data: { guidelinesVersion: '2027-02-02' } })
  })
})

describe('博客后台的接口', () => {
  const admin = () => createAdminApi(AUTH)
  const sentLines = () =>
    Promise.all(
      requests.map(async (request) => {
        const { pathname, search } = new URL(request.url)
        const body = await request.clone().text()
        return `${request.method} ${pathname}${search}${body && ` ${body}`}`
      }),
    )

  it('博客后台 / 各个接口的地址与请求体', async () => {
    answer([() => json(200, {})])
    await admin().site()
    await admin().reviews(2)
    await admin().review(ID)
    await admin().approve(ID, 'seen')
    await admin().giveBack(ID, '请注明出处')
    await admin().sitePosts(3)
    await admin().takeDown(ID, '含他人电话')
    await admin().takeDown(ID)
    await admin().restore(ID)
    await admin().writers(2)
    await admin().stopWriter(ID)
    await admin().resumeWriter('2027-01-05T06:03:22Z')

    const site = '/api/v1/admin/site'
    const reviews = '/api/v1/admin/reviews'
    expect(await sentLines()).toEqual([
      `GET ${site}`,
      `GET ${reviews}?page=2&page_size=10`,
      `GET ${reviews}/${ID}`,
      `POST ${reviews}/${ID}/approve {"profileSeen":"seen"}`,
      `POST ${reviews}/${ID}/return {"reason":"请注明出处"}`,
      `GET ${site}/posts?page=3&page_size=10`,
      `POST ${site}/posts/${ID}/unpublish {"reason":"含他人电话"}`,
      `POST ${site}/posts/${ID}/unpublish {}`,
      `POST ${site}/posts/${ID}/restore`,
      `GET ${site}/writers?page=2&page_size=10`,
      `POST ${site}/writers/stop {"profileId":"${ID}"}`,
      `POST ${site}/writers/resume {"stoppedAt":"2027-01-05T06:03:22Z"}`,
    ])
  })

  it.each([
    [404, 'review_gone'],
    [409, 'review_gone'],
    [429, 'writer_leaving'],
    [429, 'review_busy'],
    [429, 'writer_busy'],
    [409, 'not_restorable'],
    [409, 'profile_changed'],
    [409, 'profile_missing'],
  ])('博客后台 / %i %s 认得出', async (status, code) => {
    answer([() => problem(status, code)])
    expect(await admin().approve(ID, 'seen')).toEqual({ ok: false, failure: { kind: code } })
  })
})

describe('待审核里的资料', () => {
  const PROFILES = '/api/v1/admin/profile-reviews'

  it('在待审核里处理资料修改 / 资料编号只放请求正文，不进网址', async () => {
    answer([() => json(200, {})])
    await api.profileReviews(2, 50)
    answer([() => new Response(null, { status: 204 })])
    await api.approveProfile(ID, 'abc')
    await api.returnProfile(ID, 'abc', '不能冒充别人')

    const sent = await Promise.all(
      requests.map(async (request) => {
        const { pathname, search } = new URL(request.url)
        const body = await request.clone().text()
        return [`${request.method} ${pathname}${search}`, body && JSON.parse(body)]
      }),
    )
    expect(sent).toEqual([
      [`GET ${PROFILES}?page=2&page_size=50`, ''],
      [`POST ${PROFILES}/approve`, { profileId: ID, seen: 'abc' }],
      [`POST ${PROFILES}/return`, { profileId: ID, seen: 'abc', reason: '不能冒充别人' }],
    ])
  })

  it('暂时处理不了 / 429 profile_busy 认得出', async () => {
    answer([() => problem(429, 'profile_busy')])
    expect(await api.approveProfile(ID, 'abc')).toEqual(failed({ kind: 'profile_busy' }))
  })
})
