// @vitest-environment node
// Proves: site-search / 搜索词不进服务日志, the site's half. A real HTTP server stands in for the
// backend, and Next's own code prints what Next would print.
// First: it sets up what the rest of Next expects to find.
import 'next/dist/server/node-environment-baseline'
import { createServer, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { Writable } from 'node:stream'
import { formatWithOptions } from 'node:util'
import { error as nextLogError } from 'next/dist/build/output/log'
import { createHTMLErrorHandler } from 'next/dist/server/app-render/create-error-handler'
import { proxyRequest } from 'next/dist/server/lib/router-utils/proxy-request'
import { ResponseAborted } from 'next/dist/server/web/spec-extension/adapters/next-request'
import { NextRequest } from 'next/server'
import { renderToPipeableStream } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { register } from '@/instrumentation'
import { searchPosts } from '@/lib/api-client'
import { proxy } from '@/proxy'
import NotFound from '../not-found'
import SearchPage from './page'

vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useSearchParams: () => new URLSearchParams(),
}))

const WORD = '绝密词甲'
const original = { log: console.log, info: console.info, warn: console.warn, error: console.error }

let logged: string[]
let servers: Server[]

beforeEach(() => {
  logged = []
  servers = []
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => logged.push(String(chunk)) > 0)
  vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => logged.push(String(chunk)) > 0)
  // Vitest replaces the console; written out here as Node would, with every field of an error.
  const print = (...args: unknown[]) => {
    logged.push(formatWithOptions({ depth: Infinity, showHidden: true }, ...args))
  }
  Object.assign(console, { log: print, info: print, warn: print, error: print })
  register()
})

afterEach(async () => {
  Object.assign(console, original)
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  for (const server of servers) {
    server.closeAllConnections()
    await new Promise((done) => server.close(done))
  }
})

/** Starts a server and answers its address; every request goes to `answer`. */
async function listen(answer: Parameters<typeof createServer>[1]): Promise<string> {
  const server = createServer(answer)
  servers.push(server)
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

/** An address where nothing listens. */
async function deadAddress(): Promise<string> {
  const address = await listen(() => {})
  await new Promise((done) => servers.pop()!.close(done))
  return address
}

type Backend = (res: ServerResponse, q: string) => void

/** The backend the site reads from; returns the words it was asked for. */
async function givenBackend(answer: Backend): Promise<string[]> {
  const asked: string[] = []
  const address = await listen((req, res) => {
    const q = new URL(req.url!, 'http://backend').searchParams.get('q') ?? ''
    asked.push(q)
    answer(res, q)
  })
  vi.stubEnv('API_INTERNAL_URL', address)
  return asked
}

/** An answer that repeats the words, so that logging any of it would show. */
const answers =
  (status: number, code?: string): Backend =>
  (res, q) => {
    res.writeHead(status, { 'Content-Type': 'application/problem+json' })
    res.end(JSON.stringify({ status, code, detail: `${q} ${encodeURIComponent(q)}` }))
  }

const finds =
  (publishedAt: string): Backend =>
  (res, q) => {
    const item = { slug: 'a', title: [{ text: q, hit: true }], snippet: [], publishedAt }
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ items: [item], total: 1, page: 1, pageSize: 20 }))
  }

/** Renders on the server, with Next's own handling and printing of what goes wrong. */
async function renderOnServer(
  node: React.ReactNode,
  leave?: (abort: (reason: unknown) => void) => void,
): Promise<string> {
  let html = ''
  const onError = createHTMLErrorHandler(false, false, false, new Map(), [], (error) =>
    nextLogError(error),
  )
  await new Promise<void>((done) => {
    const sink = new Writable({
      write(chunk, _, next) {
        html += String(chunk)
        next()
      },
    }).on('finish', done)
    const { pipe, abort } = renderToPipeableStream(node, {
      onError,
      onAllReady: () => pipe(sink),
      onShellError: () => done(),
    })
    leave?.(abort)
  })
  return html
}

const search = (q: string, leave?: Parameters<typeof renderOnServer>[1]) =>
  renderOnServer(SearchPage({ searchParams: Promise.resolve({ q }) }), leave)

/** Neither as typed nor as an address holds it, in capitals or not. */
function expectNoWords(words = WORD) {
  const all = logged.join('\n').toLowerCase()
  for (const form of [words, encodeURIComponent(words), encodeURIComponent(words.slice(0, 4))]) {
    expect(all).not.toContain(form.toLowerCase())
  }
}

function expectOnlyReadFailure(reason: string | number) {
  expect(logged).toHaveLength(1)
  expect(JSON.parse(logged[0]!)).toEqual({
    level: 'warn',
    time: expect.any(String),
    event: 'read-failed',
    page: 'search',
    reason,
  })
}

describe('搜索词不进服务日志（站点）', () => {
  it('这里的检查看得见进了日志的词', () => {
    console.error(new Error('x', { cause: { url: `/search?q=${encodeURIComponent(WORD)}` } }))
    expect(() => expectNoWords()).toThrow()
    logged = []
    process.stdout.write(WORD)
    expect(() => expectNoWords()).toThrow()
  })

  it('搜索词不进服务日志 / 正常搜索：站点什么都不记', async () => {
    const asked = await givenBackend(finds('2026-12-10T17:00:00Z'))

    expect(await search(WORD)).toContain(`<mark>${WORD}</mark>`)
    expect(asked).toEqual([WORD])
    expect(logged).toEqual([])
  })

  it.each([
    ['没有结果', WORD, '没有找到相关的文章'],
    ['超过 50 个字符', WORD.repeat(13), '搜索词最多 50 个字'],
    ['只有符号', '§§¶¶', '请输入文字或数字'],
    ['被限流', WORD, '搜索的人有点多'],
  ])('搜索词不进服务日志 / 没有结果与被拒绝的搜索：%s', async (name, q, shown) => {
    await givenBackend(
      {
        没有结果: ((res) => {
          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ items: [], total: 0, page: 1, pageSize: 20 }))
        }) satisfies Backend,
        '超过 50 个字符': answers(400, 'query_too_long'),
        只有符号: answers(400, 'query_no_text'),
        被限流: answers(429, 'search_busy'),
      }[name]!,
    )

    expect(await search(q)).toContain(shown)
    expect(logged).toEqual([])
  })

  it('搜索词不进服务日志 / 后端报 500：只记读取失败与状态码', async () => {
    await givenBackend(answers(500))

    expect(await search(WORD)).toContain('搜索暂时用不了')
    expectOnlyReadFailure(500)
    expectNoWords()
  })

  it('搜索词不进服务日志 / 读取失败、后端连不上：只记读取失败与错误类型', async () => {
    vi.stubEnv('API_INTERNAL_URL', await deadAddress())

    expect(await search(WORD)).toContain('搜索暂时用不了')
    expectOnlyReadFailure('TypeError')
    expectNoWords()
  })

  it('搜索词不进服务日志 / 后端答的不是 JSON：错误信息里引用的内容不进日志', async () => {
    await givenBackend((res, q) => {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(q)
    })

    await search(WORD)
    expectOnlyReadFailure(200)
    expectNoWords()
  })

  it('搜索词不进服务日志 / 后端等太久：到 3 秒的时限后只记读取失败', async () => {
    const timeout = AbortSignal.timeout.bind(AbortSignal)
    const spy = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => timeout(50))
    await givenBackend(() => {})

    expect(await search(WORD)).toContain('搜索暂时用不了')
    expect(spy).toHaveBeenCalledExactlyOnceWith(3000)
    expectOnlyReadFailure('DOMException')
    expectNoWords()
  })

  it.each([
    ['照常结束', finds('2026-12-10T17:00:00Z'), 0],
    ['出错', answers(500), 1],
  ])('搜索词不进服务日志 / 浏览器中途断开：之后搜索%s', async (_, answer, lines) => {
    let answerNow = () => {}
    const asked = new Promise<void>((arrived) => {
      void givenBackend((res, q) => {
        answerNow = () => answer(res, q)
        arrived()
      })
    })
    await vi.waitFor(() => expect(servers).toHaveLength(1))
    await vi.waitFor(() => expect(process.env['API_INTERNAL_URL']).toContain('127.0.0.1'))

    const page = SearchPage({ searchParams: Promise.resolve({ q: WORD }) })
    // What Next aborts a render with when the browser has gone.
    await renderOnServer(page, (abort) => void asked.then(() => abort(new ResponseAborted())))
    answerNow()
    await page
    expect(logged).toHaveLength(lines)
    expectNoWords()
  })

  it.each([`/no-such-page?q=`, `/posts/no-such-post/?q=`])(
    '搜索词不进服务日志 / 地址写错：%s 是 404，什么都不记',
    async (path) => {
      await givenBackend(answers(404))

      const response = await proxy(
        new NextRequest(`http://blog.example.test${path}${encodeURIComponent(WORD)}`),
      )
      // Only an article's status is decided in the proxy; for the rest Next finds no route.
      expect(response.status).toBe(path.startsWith('/posts/') ? 404 : 200)
      expect(await renderOnServer(<NotFound />)).toContain('页面不存在')
      expect(logged).toEqual([])
    },
  )

  it('搜索词不进服务日志 / 站点渲染出错：Next 打印的错误里没有词', async () => {
    await givenBackend(finds('not a date'))

    await search(WORD)
    expect(logged.join('\n')).toContain('RangeError: Invalid time value')
    expectNoWords()
  })
})

describe('搜索词不进服务日志（经站点转发的接口请求）', () => {
  /** A site that forwards everything to `api` with the code Next runs for a rewrite. */
  const givenSite = (api: string) =>
    listen((req, res) => {
      const { protocol, host, pathname, searchParams } = new URL(`${api}${req.url}`)
      const query = Object.fromEntries(searchParams)
      const target = { protocol, slashes: true, host, pathname, query }
      proxyRequest(req, res, target as never).catch(() => {})
    })

  const ask = (site: string, signal?: AbortSignal) =>
    searchPosts({ baseUrl: site, query: { q: WORD, page: 'abc' as never }, signal })

  it('搜索词不进服务日志 / 参数格式不对：接口答 400，站点什么都不记', async () => {
    const asked = await givenBackend(answers(400))
    const site = await givenSite(process.env['API_INTERNAL_URL']!)

    expect((await ask(site)).response?.status).toBe(400)
    expect(asked).toEqual([WORD])
    expect(logged).toEqual([])
  })

  it('搜索词不进服务日志 / 后端连不上：Next 打印的地址不含查询串', async () => {
    const site = await givenSite(await deadAddress())

    expect((await ask(site)).response?.status).toBe(500)
    expect(logged.join('\n')).toMatch(/Failed to proxy http:\/\/127\.0\.0\.1:\d+\/api\/v1\/search /)
    expectNoWords()
  })

  it('搜索词不进服务日志 / 浏览器中途断开：转发中断开后没有词', async () => {
    const leaving = new AbortController()
    const dropped = Promise.withResolvers<void>()
    await givenBackend((res) => {
      res.on('close', () => dropped.resolve())
      leaving.abort()
    })
    const site = await givenSite(process.env['API_INTERNAL_URL']!)

    expect((await ask(site, leaving.signal)).response).toBeUndefined()
    await dropped.promise
    // Whatever Next prints about it comes after the connection has closed.
    await new Promise((done) => setTimeout(done, 100))
    expectNoWords()
  })
})
