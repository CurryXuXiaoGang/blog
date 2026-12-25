// @vitest-environment node
import { describe, it, expect } from 'vitest'
import {
  jwtExp,
  cookieOptionsFor,
  writeSession,
  clearSession,
  createRecordingJar,
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  type CookieMutation,
} from './cookies'

// Build a JWT-shaped token (header.payload.stub) with the given exp, matching stubMintTokens output
function makeToken(exp: number): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')
  const body = Buffer.from(JSON.stringify({ sub: 'test', iat: 0, exp })).toString('base64url')
  return `${header}.${body}.stub`
}

function isSetMutation(m: CookieMutation): m is {
  name: string
  value: string
  options: { httpOnly: true; sameSite: 'lax'; secure: boolean; path: '/'; maxAge: number }
} {
  return !('delete' in m)
}

describe('凭据不外泄 / 会话 Cookie 的属性', () => {
  it('writeSession 后两个 Cookie 都有 httpOnly/sameSite/path，secure:true 时带 secure，maxAge 等于 exp-now', () => {
    const nowMs = 1_000_000_000_000
    const accessExp = nowMs / 1000 + 7200
    const refreshExp = nowMs / 1000 + 2592000
    const tokens = {
      accessToken: makeToken(accessExp),
      refreshToken: makeToken(refreshExp),
    }
    const { jar, mutations } = createRecordingJar('')
    writeSession(jar, tokens, { nowMs, secure: true })

    const accessMut = mutations.find((m) => m.name === ACCESS_COOKIE && isSetMutation(m))
    const refreshMut = mutations.find((m) => m.name === REFRESH_COOKIE && isSetMutation(m))

    expect(accessMut).toBeDefined()
    expect(refreshMut).toBeDefined()

    if (accessMut && isSetMutation(accessMut)) {
      expect(accessMut.options.httpOnly).toBe(true)
      expect(accessMut.options.sameSite).toBe('lax')
      expect(accessMut.options.path).toBe('/')
      expect(accessMut.options.secure).toBe(true)
      expect(accessMut.options.maxAge).toBe(7200)
    }

    if (refreshMut && isSetMutation(refreshMut)) {
      expect(refreshMut.options.httpOnly).toBe(true)
      expect(refreshMut.options.sameSite).toBe('lax')
      expect(refreshMut.options.path).toBe('/')
      expect(refreshMut.options.secure).toBe(true)
      expect(refreshMut.options.maxAge).toBe(2592000)
    }
  })

  it('secure:false 时 options.secure 为 false', () => {
    const nowMs = 1_000_000_000_000
    const tokens = {
      accessToken: makeToken(nowMs / 1000 + 3600),
      refreshToken: makeToken(nowMs / 1000 + 86400),
    }
    const { jar, mutations } = createRecordingJar('')
    writeSession(jar, tokens, { nowMs, secure: false })

    const accessMut = mutations.find((m) => m.name === ACCESS_COOKIE && isSetMutation(m))
    if (accessMut && isSetMutation(accessMut)) {
      expect(accessMut.options.secure).toBe(false)
    }
  })
})

describe('jwtExp', () => {
  it('对 stub 签发的令牌返回载荷里的 exp', () => {
    const exp = 9_999_999_999
    const token = makeToken(exp)
    expect(jwtExp(token)).toBe(exp)
  })

  it('"garbage" 返回 null', () => {
    expect(jwtExp('garbage')).toBeNull()
  })

  it('空串返回 null', () => {
    expect(jwtExp('')).toBeNull()
  })

  it('"a.b" 两段返回 null', () => {
    expect(jwtExp('a.b')).toBeNull()
  })
})

describe('cookieOptionsFor', () => {
  it('对已过期令牌返回 null', () => {
    const nowMs = 1_000_000_000_000
    const expiredToken = makeToken(nowMs / 1000 - 100)
    expect(cookieOptionsFor(expiredToken, nowMs, true)).toBeNull()
  })

  it('maxAge 等于 exp - now（向下取整，秒）', () => {
    const nowMs = 1_000_000_000_000
    const exp = nowMs / 1000 + 3600
    const token = makeToken(exp)
    const opts = cookieOptionsFor(token, nowMs, true)
    expect(opts?.maxAge).toBe(3600)
  })

  it('maxAge = 0（刚好过期）时返回 null', () => {
    const nowMs = 1_000_000_000_000
    const exp = nowMs / 1000
    const token = makeToken(exp)
    expect(cookieOptionsFor(token, nowMs, false)).toBeNull()
  })
})

describe('writeSession', () => {
  it('过期的访问令牌不写 Cookie，改为删除同名 Cookie', () => {
    const nowMs = 1_000_000_000_000
    const tokens = {
      accessToken: makeToken(nowMs / 1000 - 100),
      refreshToken: makeToken(nowMs / 1000 + 86400),
    }
    const { jar, mutations } = createRecordingJar('')
    writeSession(jar, tokens, { nowMs, secure: true })

    const accessMut = mutations.find((m) => m.name === ACCESS_COOKIE)
    expect(accessMut).toBeDefined()
    expect(accessMut && 'delete' in accessMut).toBe(true)
    // Refresh is still valid, so it should be written
    const refreshMut = mutations.find((m) => m.name === REFRESH_COOKIE && isSetMutation(m))
    expect(refreshMut).toBeDefined()
  })
})

describe('clearSession', () => {
  it('删除两个 Cookie', () => {
    const { jar, mutations } = createRecordingJar(`${ACCESS_COOKIE}=tok1; ${REFRESH_COOKIE}=tok2`)
    clearSession(jar)
    const names = mutations.filter((m) => 'delete' in m).map((m) => m.name)
    expect(names).toContain(ACCESS_COOKIE)
    expect(names).toContain(REFRESH_COOKIE)
  })
})

describe('createRecordingJar', () => {
  it('get 解析请求头里的 Cookie 串', () => {
    const { jar } = createRecordingJar('name1=value1; name2=value2')
    expect(jar.get('name1')).toBe('value1')
    expect(jar.get('name2')).toBe('value2')
    expect(jar.get('missing')).toBeUndefined()
  })

  it('set 记录到 mutations 并反映到 get（overlay）', () => {
    const { jar, mutations } = createRecordingJar('')
    const opts = {
      httpOnly: true as const,
      sameSite: 'lax' as const,
      secure: true,
      path: '/' as const,
      maxAge: 100,
    }
    jar.set('token', 'abc', opts)
    expect(jar.get('token')).toBe('abc')
    expect(mutations).toHaveLength(1)
    expect(mutations[0]).toMatchObject({ name: 'token', value: 'abc' })
  })

  it('delete 记录到 mutations 并从 get 隐去原始值', () => {
    const { jar, mutations } = createRecordingJar('token=abc')
    jar.delete('token')
    expect(jar.get('token')).toBeUndefined()
    expect(mutations).toHaveLength(1)
    expect(mutations[0]).toMatchObject({ name: 'token', delete: true })
  })

  it('set 覆盖 initial 值，get 反映最新', () => {
    const { jar } = createRecordingJar('token=old')
    const opts = {
      httpOnly: true as const,
      sameSite: 'lax' as const,
      secure: true,
      path: '/' as const,
      maxAge: 100,
    }
    jar.set('token', 'new', opts)
    expect(jar.get('token')).toBe('new')
  })

  it('mutations 数组在多次 set/delete 后按顺序累积', () => {
    const { jar, mutations } = createRecordingJar('')
    const opts = {
      httpOnly: true as const,
      sameSite: 'lax' as const,
      secure: false,
      path: '/' as const,
      maxAge: 10,
    }
    jar.set('a', '1', opts)
    jar.delete('b')
    jar.set('a', '2', opts)
    expect(mutations).toHaveLength(3)
    expect(mutations[0]?.name).toBe('a')
    expect(mutations[1]?.name).toBe('b')
    expect(mutations[2]?.name).toBe('a')
  })
})
