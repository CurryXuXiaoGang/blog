/** Proves: blog-admin / 别人打开后台是不存在（站长的登录刚过期） */
import { render, waitFor } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import RenewForAdmin from './RenewForAdmin'

const AUTH = 'https://auth.example.test'
let requests: string[]
const reload = vi.fn()

/** `site` is what the API answers, one per request; `refresh` what renewing answers. */
function answers(site: [number, string?][], refresh = 200) {
  vi.stubGlobal('fetch', async (input: Request | string) => {
    const url = typeof input === 'string' ? input : input.url
    requests.push(new URL(url).pathname)
    if (url.startsWith(AUTH)) return new Response(null, { status: refresh })
    const [status, code] = site.shift() ?? [500]
    return Response.json({ code }, { status })
  })
}

const at = (path: string) => window.history.replaceState(null, '', path)
const show = () => render(<RenewForAdmin authUrl={AUTH} reload={reload} />)
const settle = () => new Promise((resolve) => setTimeout(resolve, 20))

// Loaded ahead: on a busy machine its first load takes longer than the tests wait.
beforeAll(() => import('./reopenForAdmin'))

beforeEach(() => {
  requests = []
  // A browser resolves `/api/...` against the page; Node's Request needs to be told the site.
  const NodeRequest = Request
  vi.stubGlobal(
    'Request',
    class extends NodeRequest {
      constructor(input: string | URL | Request, init?: RequestInit) {
        super(typeof input === 'string' ? new URL(input, 'http://blog.test') : input, init)
      }
    },
  )
  reload.mockReset()
  sessionStorage.clear()
})
afterEach(() => vi.unstubAllGlobals())

describe('站长的登录刚过期', () => {
  it.each([
    ['站长', 200, undefined],
    ['站长没过两步验证', 403, 'mfa_required'],
  ])('站长的登录刚过期 / %s：续期后重新打开一次', async (_name, status, code) => {
    at('/write/admin/posts')
    answers([[401], [status, code]])
    show()
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    expect(requests).toEqual(['/api/v1/admin/site', '/api/auth/refresh', '/api/v1/admin/site'])
  })

  it('站长的登录刚过期 / 重新打开后还是不存在页：不再重开', async () => {
    at('/write/admin')
    answers([[401], [200], [200]])
    show().unmount()
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    show()
    await settle()
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it.each<[string, [number, string?][], number]>([
    ['别人登录有效', [[404, 'not_found']], 200],
    ['别人登录过期', [[401], [404, 'not_found']], 200],
    ['没有登录', [[401]], 401],
    ['后端故障', [[500]], 200],
  ])('站长的登录刚过期 / %s：一次也不重新载入', async (_name, site, refresh) => {
    at('/write/admin')
    answers(site, refresh)
    show()
    await settle()
    expect(reload).not.toHaveBeenCalled()
  })

  it.each(['/no-such-page', '/write/administrator', '/posts/write/admin'])(
    '站长的登录刚过期 / 别的不存在的地址 %s 一个请求都不发',
    async (path) => {
      at(path)
      answers([[200]])
      show()
      await settle()
      expect(requests).toEqual([])
      expect(reload).not.toHaveBeenCalled()
    },
  )
})

describe('管理接口那份脚本按需取', () => {
  it('别的不存在的地址连脚本也不下载，后台地址才下载', async () => {
    vi.resetModules()
    /** Told when the browser would fetch the admin script. */
    const fetched = vi.fn()
    vi.doMock('@/lib/admin-api', async (importOriginal) => {
      fetched()
      return importOriginal()
    })
    const { default: Fresh } = await import('./RenewForAdmin')
    answers([[404, 'not_found']])

    at('/no-such-page')
    render(<Fresh authUrl={AUTH} reload={reload} />).unmount()
    await settle()
    expect(fetched).not.toHaveBeenCalled()

    at('/write/admin')
    render(<Fresh authUrl={AUTH} reload={reload} />)
    await waitFor(() => expect(requests).toEqual(['/api/v1/admin/site']))
    expect(fetched).toHaveBeenCalled()
    vi.doUnmock('@/lib/admin-api')
  })

  it('脚本没取到：什么也不做', async () => {
    vi.resetModules()
    vi.doMock('@/lib/admin-api', () => {
      throw new Error('chunk did not arrive')
    })
    const { default: Fresh } = await import('./RenewForAdmin')
    at('/write/admin')
    render(<Fresh authUrl={AUTH} reload={reload} />)
    await settle()
    expect(reload).not.toHaveBeenCalled()
    vi.doUnmock('@/lib/admin-api')
  })
})
