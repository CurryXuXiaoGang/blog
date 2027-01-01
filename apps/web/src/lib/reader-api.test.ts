// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import { callReader, type ReaderCallOptions } from './reader-api'

const AUTH = 'https://curryxu.com'

type Answer = { data?: unknown; error?: unknown; response?: Response }

const ok = (data: unknown): Answer => ({ data, response: new Response(null, { status: 200 }) })
const problem = (status: number, code?: string, extra: object = {}, headers = {}): Answer => ({
  error: { status, ...(code ? { code } : {}), ...extra },
  response: new Response(null, { status, headers }),
})
const expired = () => problem(401, 'unauthenticated')
const failed = (failure: object) => ({ ok: false, failure })

/** Answers each attempt in turn; the last answer repeats. */
function sends(...answers: Answer[]) {
  return vi.fn<(options: ReaderCallOptions) => Promise<Answer>>(async () =>
    answers.length > 1 ? answers.shift()! : answers[0]!,
  )
}

function renewal(status: number | 'unreachable') {
  const fetch = vi.fn(async () => {
    if (status === 'unreachable') throw new TypeError('fetch failed')
    return new Response(null, { status })
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('未登录点赞收藏时提示登录', () => {
  it('成功时给出数据；请求走本站地址并带超时', async () => {
    const send = sends(ok({ liked: true }))
    expect(await callReader(AUTH, send)).toEqual({ ok: true, data: { liked: true } })
    expect(send).toHaveBeenCalledWith({ baseUrl: '', signal: expect.any(AbortSignal) })
  })

  it('test_401续期一次后重发', async () => {
    const fetch = renewal(200)
    const send = sends(expired(), ok(1))
    expect(await callReader(AUTH, send)).toEqual({ ok: true, data: 1 })
    expect(send).toHaveBeenCalledTimes(2)
    expect(fetch).toHaveBeenCalledTimes(1)
    // each attempt has a timeout of its own
    expect(send.mock.calls[1]![0].signal).not.toBe(send.mock.calls[0]![0].signal)
  })

  it('续期结束后才收到的 401 不再续期一次，直接重发', async () => {
    const fetch = renewal(200)
    const answers: ((answer: Answer) => void)[] = []
    const late = vi.fn(() => new Promise<Answer>((resolve) => answers.push(resolve)))
    const slow = callReader(AUTH, late)
    await callReader(AUTH, sends(expired(), ok(1)))
    answers[0]!(expired())
    await vi.waitFor(() => expect(late).toHaveBeenCalledTimes(2))
    answers[1]!(ok(2))

    expect(await slow).toEqual({ ok: true, data: 2 })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('test_续期401__login_required', async () => {
    renewal(401)
    const send = sends(expired())
    expect(await callReader(AUTH, send)).toEqual(failed({ kind: 'login_required' }))
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('续期成功后仍 401（如账号已注销）__login_required，不再续期', async () => {
    const fetch = renewal(200)
    const send = sends(expired())
    expect(await callReader(AUTH, send)).toEqual(failed({ kind: 'login_required' }))
    expect(send).toHaveBeenCalledTimes(2)
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it.each([500, 'unreachable'] as const)(
    'test_登录服务不可达__unavailable（续期 %s）',
    async (s) => {
      renewal(s)
      expect(await callReader(AUTH, sends(expired()))).toEqual(failed({ kind: 'unavailable' }))
    },
  )

  it('test_登录服务不可达__unavailable（接口答 503 auth_unavailable）', async () => {
    const send = sends(problem(503, 'auth_unavailable'))
    expect(await callReader(AUTH, send)).toEqual(failed({ kind: 'unavailable' }))
  })

  it.each([
    ['响应体', problem(429, undefined, { retryAfterSeconds: 42 }), 42],
    ['响应头', problem(429, undefined, {}, { 'Retry-After': '17' }), 17],
    ['都没有时按一分钟', problem(429), 60],
  ])('test_429带秒数（%s）', async (_, answer, seconds) => {
    expect(await callReader(AUTH, sends(answer))).toEqual(failed({ kind: 'rate_limited', seconds }))
  })

  it.each([
    ['没有回应', { error: new TypeError('fetch failed') }, { kind: 'network' }],
    [
      '成功但响应体没收全',
      { error: new SyntaxError(), response: new Response(null, { status: 200 }) },
      { kind: 'network' },
    ],
    ['404', problem(404), { kind: 'not_found' }],
    ['408 当作网络慢', problem(408, 'request_timeout'), { kind: 'network' }],
    ['blocked', problem(403, 'blocked'), { kind: 'blocked' }],
    ['nickname_required', problem(409, 'nickname_required'), { kind: 'nickname_required' }],
    [
      '其他带 code 的拒绝',
      problem(403, 'origin_not_allowed'),
      { kind: 'refused', code: 'origin_not_allowed' },
    ],
    ['500', problem(500), { kind: 'server' }],
    [
      '转发失败的纯文本',
      { error: 'Bad Gateway', response: new Response(null, { status: 502 }) },
      { kind: 'server' },
    ],
  ])('其他结果归类：%s', async (_, answer, failure) => {
    expect(await callReader(AUTH, sends(answer))).toEqual(failed(failure))
  })
})
