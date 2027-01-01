// @vitest-environment node
/**
 * Every branch of design D6.
 * Proves: 文章地址与旧地址跳转、不存在与未公开的文章返回 404、文章读取失败
 */
import { NextRequest } from 'next/server'
import { getRewrittenUrl, isRewrite } from 'next/experimental/testing/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getAuthor, getOpenWriting, getPost } from '@/lib/api-client'
import { config, proxy } from './proxy'

vi.mock('@/lib/api-client', () => ({
  getAuthor: vi.fn(),
  getOpenWriting: vi.fn(),
  getPost: vi.fn(),
}))

const ORIGIN = 'http://blog.example.test'

const call = (path: string) => proxy(new NextRequest(`${ORIGIN}${path}`))

/** What the generated client returns for a given API status (undefined: no response). */
function apiAnswers(status: number | undefined, location?: string): void {
  vi.mocked(getPost).mockResolvedValue({
    response:
      status === undefined
        ? undefined
        : new Response(null, { status, headers: location ? { Location: location } : {} }),
  } as unknown as Awaited<ReturnType<typeof getPost>>)
}

const passedThrough = (response: Response) => response.headers.get('x-middleware-next') === '1'

/** The lines the logger wrote to stdout. */
let logged: string[]

beforeEach(() => {
  vi.mocked(getPost).mockReset()
  vi.mocked(getAuthor).mockReset()
  vi.mocked(getOpenWriting).mockReset()
  logged = []
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    logged.push(String(chunk))
    return true
  })
})

afterEach(() => vi.restoreAllMocks())

describe('文章地址与旧地址跳转', () => {
  it('文章地址与旧地址跳转 / 已发布且带斜杠时放行，接口调用不跟随跳转', async () => {
    apiAnswers(200)
    const response = await call('/posts/a/')

    expect(passedThrough(response)).toBe(true)
    expect(getPost).toHaveBeenCalledTimes(1)
    expect(vi.mocked(getPost).mock.calls[0]![0]).toMatchObject({
      path: { slug: 'a' },
      redirect: 'manual',
      cache: 'no-store',
    })
    expect(vi.mocked(getPost).mock.calls[0]![0].signal).toBeInstanceOf(AbortSignal)
  })

  it('文章地址与旧地址跳转 / 缺结尾斜杠时 301 到带斜杠地址，保留查询串', async () => {
    apiAnswers(200)
    const response = await call('/posts/a?from=x')

    expect(response.status).toBe(301)
    expect(response.headers.get('Location')).toBe(`${ORIGIN}/posts/a/?from=x`)
    expect(response.headers.get('Cache-Control')).toBe('no-cache')
  })

  it.each(['/posts/a/?from=x', '/posts/a?from=x'])(
    '文章地址与旧地址跳转 / 旧地址一次 301 到当前地址 %s',
    async (path) => {
      apiAnswers(301, '/api/v1/posts/c')
      const response = await call(path)

      expect(response.status).toBe(301)
      expect(response.headers.get('Location')).toBe(`${ORIGIN}/posts/c/?from=x`)
      expect(response.headers.get('Cache-Control')).toBe('no-cache')
    },
  )

  it.each([
    ['/login/', `${ORIGIN}/login`],
    ['/api/v1/posts/?page_size=3', `${ORIGIN}/api/v1/posts?page_size=3`],
    ['/posts/', `${ORIGIN}/posts`],
    ['//other.example/', `${ORIGIN}/other.example`],
  ])('文章地址与旧地址跳转 / 其他地址 %s 仍以 308 去掉斜杠', async (path, location) => {
    const response = await call(path)

    expect(response.status).toBe(308)
    expect(response.headers.get('Location')).toBe(location)
    expect(getPost).not.toHaveBeenCalled()
  })

  it.each(['/', '/?page=2', '/login', '/api/v1/posts'])(
    '文章地址与旧地址跳转 / 其他地址 %s 放行',
    async (path) => {
      expect(passedThrough(await call(path))).toBe(true)
      expect(getPost).not.toHaveBeenCalled()
    },
  )

  it('文章地址与旧地址跳转 / 健康检查与 _next 不经过 proxy', () => {
    expect(config.matcher).toEqual(['/((?!_next/|healthz$).*)'])
  })
})

const isNotFound = (response: Response) => {
  expect(response.status).toBe(404)
  expect(isRewrite(response as never)).toBe(true)
  expect(getRewrittenUrl(response as never)).toBe(`${ORIGIN}/_post-not-found`)
  expect(response.headers.get('Location')).toBeNull()
}

describe('不存在与未公开的文章返回 404', () => {
  it('不存在与未公开的文章返回 404 / 接口答 404 时改写到 not-found 页', async () => {
    apiAnswers(404)
    isNotFound(await call('/posts/nope/'))
  })

  it.each(['/posts/A_B/', '/posts/A_B', '/posts/a%2Fb/', `/posts/${'a'.repeat(101)}/`])(
    '不存在与未公开的文章返回 404 / 不合法的 slug %s 不调接口',
    async (path) => {
      isNotFound(await call(path))
      expect(getPost).not.toHaveBeenCalled()
    },
  )

  it('不存在与未公开的文章返回 404 / 100 字符的 slug 仍查接口', async () => {
    apiAnswers(404)
    await call(`/posts/${'a'.repeat(100)}/`)
    expect(getPost).toHaveBeenCalledTimes(1)
  })
})

describe('文章读取失败', () => {
  it.each([
    ['接口 500', 500, undefined],
    ['没有响应或超时', undefined, undefined],
    ['301 没有 Location', 301, undefined],
    ['301 指向不合法的 slug', 301, '/api/v1/posts/A_B'],
  ])('文章读取失败 / %s 时原地址返回 503', async (_name, status, location) => {
    apiAnswers(status, location)
    const response = await call('/posts/a/?from=x')

    expect(response.status).toBe(503)
    expect(getRewrittenUrl(response)).toBe(`${ORIGIN}/posts/a/?from=x`)
    expect(response.headers.get('Location')).toBeNull()
  })
})

describe('文章读取失败的日志', () => {
  /** A request and an answer full of things that must stay out of the log. */
  const request = () =>
    new NextRequest(`${ORIGIN}/posts/a/?from=query-secret`, {
      headers: { Cookie: 'cx_access=cookie-secret', 'X-Probe': 'header-secret' },
    })

  function expectOneWarning(reason: unknown): void {
    expect(logged).toHaveLength(1)
    const { time, ...line } = JSON.parse(logged[0]!) as Record<string, unknown>
    expect(time).toEqual(expect.any(String))
    // Exactly these fields, so nothing else of the request or the answer can be in it.
    expect(line).toEqual({
      level: 'warn',
      event: 'read-failed',
      page: 'proxy',
      reason,
      slug: 'a',
    })
    expect(logged[0]).not.toMatch(/secret/)
  }

  it('文章读取失败 / proxy 返回 503 时记一条 warn：状态码', async () => {
    vi.mocked(getPost).mockResolvedValue({
      error: { detail: 'body-secret' },
      response: new Response('body-secret', { status: 500 }),
    } as never)
    await proxy(request())

    expectOneWarning(500)
  })

  it('文章读取失败 / proxy 返回 503 时记一条 warn：没有响应时记异常类名', async () => {
    vi.mocked(getPost).mockResolvedValue({
      error: new TypeError('message-secret'),
      response: undefined,
    } as never)
    await proxy(request())

    expectOneWarning('TypeError')
  })

  it.each([200, 404])('文章读取失败 / 接口答 %i 不记日志', async (status) => {
    apiAnswers(status)
    await proxy(request())

    expect(logged).toEqual([])
  })

  it('文章读取失败 / 不合法的 slug 不记日志', async () => {
    await call('/posts/A_B/')

    expect(logged).toEqual([])
  })
})

describe('写作页面的界面语言', () => {
  it.each(['/write', '/write/edit', '/write/images'])(
    '写作页面的界面语言 / %s 原样放行，不改请求头',
    async (path) => {
      const response = await call(path)

      expect(passedThrough(response)).toBe(true)
      expect(response.headers.get('x-middleware-override-headers')).toBeNull()
    },
  )
})

function authorApiAnswers(status: number | undefined): void {
  vi.mocked(getAuthor).mockResolvedValue({
    response: status === undefined ? undefined : new Response(null, { status }),
  } as unknown as Awaited<ReturnType<typeof getAuthor>>)
}

describe('作者主页', () => {
  it('作者主页 / 带斜杠且作者存在时放行', async () => {
    authorApiAnswers(200)
    const response = await call('/authors/linyi/')

    expect(passedThrough(response)).toBe(true)
    expect(vi.mocked(getAuthor).mock.calls[0]![0]).toMatchObject({
      path: { handle: 'linyi' },
      cache: 'no-store',
    })
    expect(vi.mocked(getAuthor).mock.calls[0]![0].signal).toBeInstanceOf(AbortSignal)
    expect(getPost).not.toHaveBeenCalled()
  })

  it('作者主页 / 缺结尾斜杠时 301 到带斜杠地址，保留查询串、不长期缓存', async () => {
    authorApiAnswers(200)
    const response = await call('/authors/linyi?page=2')

    expect(response.status).toBe(301)
    expect(response.headers.get('Location')).toBe(`${ORIGIN}/authors/linyi/?page=2`)
    expect(response.headers.get('Cache-Control')).toBe('no-cache')
  })

  it.each(['/authors/nobody/', '/authors/nobody'])(
    '作者主页 / 不存在的地址与功能关闭：接口答 404 时 %s 是 404',
    async (path) => {
      authorApiAnswers(404)
      isNotFound(await call(path))
      expect(logged).toEqual([])
    },
  )

  it.each(['/authors/LinYi/', '/authors/a/', `/authors/${'a'.repeat(31)}/`, '/authors/a%2Fb/'])(
    '作者主页 / 不合法的地址 %s 是 404，不调接口',
    async (path) => {
      isNotFound(await call(path))
      expect(getAuthor).not.toHaveBeenCalled()
    },
  )

  it.each([500, undefined])(
    '作者主页 / 读取失败（%s）时原地址返回 503 并记一条 warn',
    async (status) => {
      authorApiAnswers(status)
      const response = await call('/authors/linyi/?page=2')

      expect(response.status).toBe(503)
      expect(getRewrittenUrl(response)).toBe(`${ORIGIN}/authors/linyi/?page=2`)
      expect(logged).toHaveLength(1)
      expect(JSON.parse(logged[0]!)).toMatchObject({
        event: 'read-failed',
        page: 'proxy',
        slug: 'linyi',
      })
    },
  )
})

function openWritingAnswers(status: number | undefined): void {
  vi.mocked(getOpenWriting).mockResolvedValue({
    response: status === undefined ? undefined : new Response(null, { status }),
  } as unknown as Awaited<ReturnType<typeof getOpenWriting>>)
}

describe('开放写作开关', () => {
  const PAGES = ['/write/guidelines', '/write/start']

  it.each(PAGES)('开放写作开关 / 开启时 %s 放行', async (path) => {
    openWritingAnswers(200)

    expect(passedThrough(await call(path))).toBe(true)
    expect(vi.mocked(getOpenWriting).mock.calls[0]![0]).toMatchObject({ cache: 'no-store' })
    expect(vi.mocked(getOpenWriting).mock.calls[0]![0]!.signal).toBeInstanceOf(AbortSignal)
  })

  it.each(PAGES)('开放写作开关 / 默认关闭：%s 与不存在的网址一样是 404', async (path) => {
    openWritingAnswers(404)

    isNotFound(await call(path))
    expect(logged).toEqual([])
  })

  it.each([500, undefined])(
    '开放写作开关 / 读不出开关（%s）时按关着：404，记一条 warn',
    async (status) => {
      openWritingAnswers(status)

      isNotFound(await call('/write/guidelines'))
      expect(logged).toHaveLength(1)
      expect(JSON.parse(logged[0]!)).toMatchObject({ event: 'read-failed', page: 'proxy' })
    },
  )

  it('开放写作开关 / 结尾带斜杠的地址照其他地址一样 308，不问开关', async () => {
    expect((await call('/write/guidelines/')).status).toBe(308)
    expect(getOpenWriting).not.toHaveBeenCalled()
  })
})

describe('开始写作页不许被嵌入', () => {
  it('开启时 /write/start 带 frame-ancestors，守则页不带；关着时 404 也不带', async () => {
    openWritingAnswers(200)
    const start = await call('/write/start')
    expect(start.headers.get('Content-Security-Policy')).toBe("frame-ancestors 'none'")
    const guidelines = await call('/write/guidelines')
    expect(guidelines.headers.get('Content-Security-Policy')).toBeNull()

    openWritingAnswers(404)
    expect((await call('/write/start')).headers.get('Content-Security-Policy')).toBeNull()
  })
})
