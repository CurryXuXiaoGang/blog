import { afterEach, describe, expect, it, vi } from 'vitest'
import { dropUnsentSaves, fetchSignedIn, saveLanguage } from './signedIn'

const AUTH = 'https://curryxu.com'

type Answer = (url: string, init: RequestInit) => Promise<Response>

function stubFetch(answer: Answer) {
  const fetch = vi.fn<Answer>(answer)
  vi.stubGlobal('fetch', fetch)
  return fetch
}

const reply =
  (body: unknown, status = 200) =>
  async () =>
    new Response(JSON.stringify(body), { status })

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('浏览器向登录服务询问登录状态', () => {
  it('只带凭证、不走缓存、没有请求头,有超时', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout')
    const fetch = stubFetch(reply({ signedIn: true, language: 'en' }))

    await fetchSignedIn(AUTH)

    expect(fetch).toHaveBeenCalledTimes(1)
    expect(fetch).toHaveBeenCalledWith(`${AUTH}/api/auth/signed-in`, {
      credentials: 'include',
      cache: 'no-store',
      signal: expect.any(AbortSignal),
    })
    expect(timeout).toHaveBeenCalledWith(10_000)
    expect(fetch.mock.calls[0][1].signal).toBe(timeout.mock.results[0].value)
  })

  it.each([
    [{ signedIn: true, language: 'en' }],
    [{ signedIn: true, language: 'zh' }],
    [{ signedIn: false, language: null }],
  ])('答复 %j 原样返回', async (body) => {
    stubFetch(reply(body))

    await expect(fetchSignedIn(AUTH)).resolves.toStrictEqual(body)
  })

  it.each([
    ['是 fr', { signedIn: true, language: 'fr' }],
    ['缺失', { signedIn: true }],
  ])('language %s 时当作没选过', async (_, body) => {
    stubFetch(reply(body))

    await expect(fetchSignedIn(AUTH)).resolves.toStrictEqual({ signedIn: true, language: null })
  })

  it.each<[string, Answer]>([
    ['signedIn 缺失', reply({ language: 'en' })],
    ['signedIn 是字符串', reply({ signedIn: 'true', language: 'en' })],
    ['正文是 null', reply(null)],
    ['正文不是 JSON', async () => new Response('<html>', { status: 200 })],
    ['状态 503', reply({ signedIn: true, language: 'en' }, 503)],
    ['fetch 抛错', async () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('答复形状不对或问不到_%s', async (_, answer) => {
    stubFetch(answer)

    await expect(fetchSignedIn(AUTH)).resolves.toBeNull()
  })
})

describe('把语言存进账号', () => {
  it('POST 带凭证,只带一个 Content-Type 头,有超时', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout')
    const fetch = stubFetch(reply({}))

    await expect(saveLanguage(AUTH, 'en')).resolves.toBe(true)

    expect(fetch).toHaveBeenCalledTimes(1)
    expect(fetch).toHaveBeenCalledWith(`${AUTH}/api/auth/language`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: '{"language":"en"}',
      signal: expect.any(AbortSignal),
    })
    expect(timeout).toHaveBeenCalledWith(10_000)
    expect(fetch.mock.calls[0][1].signal).toBe(timeout.mock.results[0].value)
  })

  it('连点两次按先后发:上一次有结果了才发下一次', async () => {
    let answerFirst!: (response: Response) => void
    const fetch = stubFetch(reply({}))
    fetch.mockImplementationOnce(() => new Promise<Response>((resolve) => (answerFirst = resolve)))

    const first = saveLanguage(AUTH, 'en')
    const second = saveLanguage(AUTH, 'zh')
    await new Promise((resolve) => setTimeout(resolve))
    expect(fetch).toHaveBeenCalledTimes(1)

    answerFirst(new Response('{}', { status: 200 }))
    await expect(Promise.all([first, second])).resolves.toEqual([true, true])
    expect(fetch.mock.calls.map(([, init]) => init.body)).toEqual([
      '{"language":"en"}',
      '{"language":"zh"}',
    ])
  })

  it('丢掉排队的:已发出的不中止,没发出的不再发,之后存的照发', async () => {
    let answerFirst!: (response: Response) => void
    const fetch = stubFetch(reply({}))
    fetch.mockImplementationOnce(() => new Promise<Response>((resolve) => (answerFirst = resolve)))

    const sent = saveLanguage(AUTH, 'en')
    const queued = saveLanguage(AUTH, 'zh')
    await new Promise((resolve) => setTimeout(resolve))
    dropUnsentSaves()
    const later = saveLanguage(AUTH, 'en')
    expect(fetch.mock.calls[0][1].signal?.aborted).toBe(false)

    answerFirst(new Response('{}', { status: 200 }))
    await expect(Promise.all([sent, queued, later])).resolves.toEqual([true, false, true])
    expect(fetch.mock.calls.map(([, init]) => init.body)).toEqual([
      '{"language":"en"}',
      '{"language":"en"}',
    ])
  })

  it.each<[string, Answer]>([
    ['401', reply({}, 401)],
    ['403', reply({}, 403)],
    ['抛错', async () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('没存上_%s,后面的一次照发', async (_, answer) => {
    const fetch = stubFetch(reply({}))
    fetch.mockImplementationOnce(answer)

    const first = saveLanguage(AUTH, 'en')
    const second = saveLanguage(AUTH, 'zh')

    await expect(first).resolves.toBe(false)
    await expect(second).resolves.toBe(true)
  })
})
