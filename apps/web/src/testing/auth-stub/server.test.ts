// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { startAuthStub } from './server'
import type { AuthStub } from './server'
import type { SendCodePurpose } from '@/lib/auth-api/types'

let stub: AuthStub

beforeAll(async () => {
  stub = await startAuthStub()
})

afterAll(async () => {
  await stub.close()
})

beforeEach(() => {
  stub.reset()
})

async function post(path: string, body: unknown, headers?: Record<string, string>) {
  return fetch(`${stub.baseUrl}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })
}

async function get(path: string, headers?: Record<string, string>) {
  return fetch(`${stub.baseUrl}${path}`, {
    method: 'GET',
    headers: { ...headers },
  })
}

describe('认证服务替身契约', () => {
  it('register 201 返回 accessToken、refreshToken、isNew、user', async () => {
    stub.issueCode('newuser@example.com', '123456')
    const res = await post('/auth/register', {
      email: 'newuser@example.com',
      code: '123456',
      password: 'Password1!',
      nickname: '小艾',
    })
    expect(res.status).toBe(201)
    const body = (await res.json()) as unknown
    expect(body).toMatchObject({
      accessToken: expect.any(String),
      refreshToken: expect.any(String),
      isNew: true,
      user: {
        id: expect.any(String),
        nickname: expect.any(String),
        avatarUrl: null,
        timezone: expect.any(String),
      },
    })
  })

  it('login 200 返回 accessToken、refreshToken、isNew=false、user', async () => {
    stub.seedUser({ email: 'login@example.com', password: 'Password1!' })
    const res = await post('/auth/login', { email: 'login@example.com', password: 'Password1!' })
    expect(res.status).toBe(200)
    const body = (await res.json()) as unknown
    expect(body).toMatchObject({
      accessToken: expect.any(String),
      refreshToken: expect.any(String),
      isNew: false,
      user: { id: expect.any(String) },
    })
  })

  it('refresh 201 返回 accessToken、refreshToken', async () => {
    stub.seedUser({ email: 'refresh@example.com', password: 'Password1!' })
    const tokens = stub.mintTokens('refresh@example.com')
    const res = await post('/auth/refresh', { refreshToken: tokens.refreshToken })
    expect(res.status).toBe(201)
    const body = (await res.json()) as unknown
    expect(body).toMatchObject({
      accessToken: expect.any(String),
      refreshToken: expect.any(String),
    })
  })

  it('agree 201 返回 {success: true}', async () => {
    stub.seedUser({ email: 'agree@example.com', password: 'Password1!' })
    stub.setLegal({ version: '1.0', terms: '<p>Terms</p>', privacy: '<p>Privacy</p>' })
    const tokens = stub.mintTokens('agree@example.com')
    const res = await post(
      '/legal/agree',
      { version: '1.0' },
      { Authorization: `Bearer ${tokens.accessToken}` },
    )
    expect(res.status).toBe(201)
    const body = (await res.json()) as unknown
    expect(body).toMatchObject({ success: true })
  })

  it('邮箱 trim 并转小写：大小写与空格混合的邮箱登录成功', async () => {
    stub.seedUser({ email: 'cased@example.com', password: 'Password1!' })
    const res = await post('/auth/login', {
      email: '  CASED@EXAMPLE.COM  ',
      password: 'Password1!',
    })
    expect(res.status).toBe(200)
  })

  it('sendCode 未注册邮箱返回 200 {resendAfterSeconds:60}', async () => {
    const res = await post('/auth/email/send-code', {
      email: 'fresh@example.com',
      purpose: 'register',
    })
    expect(res.status).toBe(200)
    const body = (await res.json()) as unknown
    expect(body).toMatchObject({ resendAfterSeconds: 60 })
  })

  it('sendCode 已注册邮箱返回 409 该邮箱已注册', async () => {
    stub.seedUser({ email: 'known@example.com', password: 'Password1!' })
    const res = await post('/auth/email/send-code', {
      email: 'known@example.com',
      purpose: 'register',
    })
    expect(res.status).toBe(409)
    const body = (await res.json()) as unknown
    expect(body).toMatchObject({ message: '该邮箱已注册' })
  })

  it('register 验证码不符返回 400 验证码错误或已过期', async () => {
    const res = await post('/auth/register', {
      email: 'newreg2@example.com',
      code: '999999',
      password: 'Password1!',
      nickname: '小艾',
    })
    expect(res.status).toBe(400)
    const body = (await res.json()) as unknown
    expect(body).toMatchObject({ message: '验证码错误或已过期' })
  })

  it('register 密码不合规返回 400 带规则文案', async () => {
    stub.issueCode('weakpw@example.com', '111111')
    const res = await post('/auth/register', {
      email: 'weakpw@example.com',
      code: '111111',
      password: 'weak',
      nickname: '小艾',
    })
    expect(res.status).toBe(400)
    const body = (await res.json()) as { message?: string }
    expect(typeof body.message).toBe('string')
    expect(body.message!.length).toBeGreaterThan(0)
  })
})

describe('W4a / 密码规则与真实服务一致', () => {
  it('W4a: abc12345（字母+数字，8 位）注册成功', async () => {
    stub.issueCode('pwtest1@example.com', '000001')
    const res = await post('/auth/register', {
      email: 'pwtest1@example.com',
      code: '000001',
      password: 'abc12345',
      nickname: '小艾',
    })
    expect(res.status).toBe(201)
  })

  it('W4a: 纯字母密码返回 400 密码需要同时包含字母和数字', async () => {
    stub.issueCode('pwtest2@example.com', '000002')
    const res = await post('/auth/register', {
      email: 'pwtest2@example.com',
      code: '000002',
      password: 'abcdefgh',
      nickname: '小艾',
    })
    expect(res.status).toBe(400)
    const body = (await res.json()) as { message?: string }
    expect(body.message).toBe('密码需要同时包含字母和数字')
  })

  it('W4a: 纯数字密码返回 400 密码需要同时包含字母和数字', async () => {
    stub.issueCode('pwtest3@example.com', '000003')
    const res = await post('/auth/register', {
      email: 'pwtest3@example.com',
      code: '000003',
      password: '12345678',
      nickname: '小艾',
    })
    expect(res.status).toBe(400)
    const body = (await res.json()) as { message?: string }
    expect(body.message).toBe('密码需要同时包含字母和数字')
  })

  it('W4a: 7 位密码返回 400 密码至少需要 8 位', async () => {
    stub.issueCode('pwtest4@example.com', '000004')
    const res = await post('/auth/register', {
      email: 'pwtest4@example.com',
      code: '000004',
      password: 'abc1234',
      nickname: '小艾',
    })
    expect(res.status).toBe(400)
    const body = (await res.json()) as { message?: string }
    expect(body.message).toBe('密码至少需要 8 位')
  })

  it('W4a: 65 位密码返回 400 密码最多 64 位', async () => {
    stub.issueCode('pwtest5@example.com', '000005')
    const res = await post('/auth/register', {
      email: 'pwtest5@example.com',
      code: '000005',
      password: 'a1' + 'x'.repeat(63), // 65 chars
      nickname: '小艾',
    })
    expect(res.status).toBe(400)
    const body = (await res.json()) as { message?: string }
    expect(body.message).toBe('密码最多 64 位')
  })

  it('W4a: 旧规则有效密码 Password1! 仍然有效', async () => {
    stub.issueCode('pwtest6@example.com', '000006')
    const res = await post('/auth/register', {
      email: 'pwtest6@example.com',
      code: '000006',
      password: 'Password1!',
      nickname: '小艾',
    })
    expect(res.status).toBe(201)
  })
})

describe('认证服务替身契约（续）', () => {
  it('login 失败返回 401 邮箱或密码错误', async () => {
    stub.seedUser({ email: 'wrongpw@example.com', password: 'Password1!' })
    const res = await post('/auth/login', { email: 'wrongpw@example.com', password: 'wrongpass' })
    expect(res.status).toBe(401)
    const body = (await res.json()) as unknown
    expect(body).toMatchObject({ message: '邮箱或密码错误' })
  })

  it('refresh 无效 token 返回 401 refresh token 已过期，请重新登录', async () => {
    const res = await post('/auth/refresh', { refreshToken: 'invalid.token.here' })
    expect(res.status).toBe(401)
    const body = (await res.json()) as unknown
    expect(body).toMatchObject({ message: 'refresh token 已过期，请重新登录' })
  })

  it('me 令牌无效返回 401 token 无效或已过期', async () => {
    const res = await get('/users/me', { Authorization: 'Bearer invalid.token.here' })
    expect(res.status).toBe(401)
    const body = (await res.json()) as unknown
    expect(body).toMatchObject({ message: 'token 无效或已过期' })
  })

  it('agree 版本不符返回 400 Invalid or outdated version', async () => {
    stub.seedUser({ email: 'agreeV@example.com', password: 'Password1!' })
    stub.setLegal({ version: '1.0', terms: '<p>Terms</p>', privacy: '<p>Privacy</p>' })
    const tokens = stub.mintTokens('agreeV@example.com')
    const res = await post(
      '/legal/agree',
      { version: '99.0' },
      { Authorization: `Bearer ${tokens.accessToken}` },
    )
    expect(res.status).toBe(400)
    const body = (await res.json()) as unknown
    expect(body).toMatchObject({ message: 'Invalid or outdated version' })
  })

  it('请求头（键小写）记入 requests', async () => {
    await post(
      '/auth/login',
      { email: 'u@example.com', password: 'x' },
      {
        'X-Service-Key': 'mykey',
        'X-Custom': 'value',
      },
    )
    const req = stub.requests.find((r) => r.op === 'login')
    expect(req?.headers['x-service-key']).toBe('mykey')
    expect(req?.headers['x-custom']).toBe('value')
  })

  it('响应体 user 与 samples.ts 同形', async () => {
    stub.seedUser({ email: 'shape@example.com', password: 'Password1!' })
    const res = await post('/auth/login', { email: 'shape@example.com', password: 'Password1!' })
    const body = (await res.json()) as { user: Record<string, unknown> }
    // Must have exactly the AuthUser fields (id, nickname, avatarUrl, timezone)
    expect(body.user).toHaveProperty('id')
    expect(body.user).toHaveProperty('nickname')
    expect(body.user).toHaveProperty('avatarUrl')
    expect(body.user).toHaveProperty('timezone')
  })

  it('revokeAll 使此前签发的令牌 401', async () => {
    stub.seedUser({ email: 'revoke@example.com', password: 'Password1!' })
    const tokens = stub.mintTokens('revoke@example.com')
    stub.revokeAll()
    const res = await get('/users/me', { Authorization: `Bearer ${tokens.accessToken}` })
    expect(res.status).toBe(401)
  })

  it('failAll 注入持续失败，null 清除', async () => {
    stub.failAll('login', { status: 503, body: { message: '服务不可用' } })
    const res1 = await post('/auth/login', { email: 'u@example.com', password: 'x' })
    expect(res1.status).toBe(503)
    stub.failAll('login', null)
    stub.seedUser({ email: 'fa@example.com', password: 'Password1!' })
    const res2 = await post('/auth/login', { email: 'fa@example.com', password: 'Password1!' })
    expect(res2.status).toBe(200)
  })

  it('mintTokens 默认 ttl，负数表示已过期', async () => {
    stub.seedUser({ email: 'ttl@example.com', password: 'Password1!' })
    const expiredTokens = stub.mintTokens('ttl@example.com', { accessSec: -1 })
    const res = await get('/users/me', { Authorization: `Bearer ${expiredTokens.accessToken}` })
    expect(res.status).toBe(401)
  })

  it('legalVersion 返回 {termsVersion, privacyVersion}', async () => {
    stub.setLegal({ version: '2.0', terms: '<p>T</p>', privacy: '<p>P</p>' })
    const res = await get('/legal/version')
    expect(res.status).toBe(200)
    const body = (await res.json()) as unknown
    expect(body).toMatchObject({ termsVersion: '2.0', privacyVersion: '2.0' })
  })

  it('legalTerms 返回 {version, html}', async () => {
    stub.setLegal({ version: '1.5', terms: '<p>Terms text</p>', privacy: '<p>Privacy text</p>' })
    const res = await get('/legal/terms')
    expect(res.status).toBe(200)
    const body = (await res.json()) as unknown
    expect(body).toMatchObject({ version: '1.5', html: '<p>Terms text</p>' })
  })

  it('legalPrivacy 返回 {version, html}', async () => {
    stub.setLegal({ version: '1.5', terms: '<p>T</p>', privacy: '<p>Privacy text</p>' })
    const res = await get('/legal/privacy')
    expect(res.status).toBe(200)
    const body = (await res.json()) as unknown
    expect(body).toMatchObject({ version: '1.5', html: '<p>Privacy text</p>' })
  })
})

async function del(path: string, headers?: Record<string, string>) {
  return fetch(`${stub.baseUrl}${path}`, {
    method: 'DELETE',
    headers: { ...headers },
  })
}

describe('deleteAccount / 注销账号', () => {
  it('无令牌或无效令牌得 401', async () => {
    const res1 = await del('/users/me')
    expect(res1.status).toBe(401)
    const body1 = (await res1.json()) as unknown
    expect(body1).toMatchObject({ message: 'token 无效或已过期' })

    const res2 = await del('/users/me', { Authorization: 'Bearer invalid.token.here' })
    expect(res2.status).toBe(401)
    const body2 = (await res2.json()) as unknown
    expect(body2).toMatchObject({ message: 'token 无效或已过期' })
  })

  it('注销成功后用户与令牌失效', async () => {
    stub.seedUser({ email: 'alice@example.com', password: 'Password1!' })
    const tokens = stub.mintTokens('alice@example.com')

    const res = await del('/users/me', { Authorization: `Bearer ${tokens.accessToken}` })
    expect(res.status).toBe(200)
    const body = (await res.json()) as unknown
    expect(body).toMatchObject({ success: true, message: '账号已注销' })

    const meRes = await get('/users/me', { Authorization: `Bearer ${tokens.accessToken}` })
    expect(meRes.status).toBe(401)

    const loginRes = await post('/auth/login', {
      email: 'alice@example.com',
      password: 'Password1!',
    })
    expect(loginRes.status).toBe(401)
    const loginBody = (await loginRes.json()) as unknown
    expect(loginBody).toMatchObject({ message: '邮箱或密码错误' })

    const refreshRes = await post('/auth/refresh', { refreshToken: tokens.refreshToken })
    expect(refreshRes.status).toBe(401)
  })

  it('注销只影响当事人', async () => {
    stub.seedUser({ email: 'alice2@example.com', password: 'Password1!' })
    stub.seedUser({ email: 'bob@example.com', password: 'Password1!' })

    const aliceTokens = stub.mintTokens('alice2@example.com')
    const bobTokens = stub.mintTokens('bob@example.com')

    const res = await del('/users/me', { Authorization: `Bearer ${aliceTokens.accessToken}` })
    expect(res.status).toBe(200)

    const bobMeRes = await get('/users/me', { Authorization: `Bearer ${bobTokens.accessToken}` })
    expect(bobMeRes.status).toBe(200)
  })

  it('delayNext 先延迟再成功', async () => {
    stub.seedUser({ email: 'delay@example.com', password: 'Password1!' })
    const tokens = stub.mintTokens('delay@example.com')

    stub.delayNext('deleteAccount', 200)

    const start = Date.now()
    const res = await del('/users/me', { Authorization: `Bearer ${tokens.accessToken}` })
    const elapsed = Date.now() - start

    expect(elapsed).toBeGreaterThanOrEqual(200)
    expect(res.status).toBe(200)

    // Second request — delay was consumed, should be fast
    stub.seedUser({ email: 'delay2@example.com', password: 'Password1!' })
    const tokens2 = stub.mintTokens('delay2@example.com')

    const start2 = Date.now()
    const res2 = await del('/users/me', { Authorization: `Bearer ${tokens2.accessToken}` })
    const elapsed2 = Date.now() - start2

    expect(elapsed2).toBeLessThan(200)
    expect(res2.status).toBe(200)
  })

  it('failNext deleteAccount 生效；reset 清掉未用完的延迟', async () => {
    stub.seedUser({ email: 'failnext@example.com', password: 'Password1!' })
    const tokens = stub.mintTokens('failnext@example.com')

    stub.failNext('deleteAccount', { status: 500 })
    const res = await del('/users/me', { Authorization: `Bearer ${tokens.accessToken}` })
    expect(res.status).toBe(500)

    // Set a long delay, then reset — delay should be cleared
    stub.delayNext('deleteAccount', 5000)
    stub.reset()

    stub.seedUser({ email: 'afterreset@example.com', password: 'Password1!' })
    const tokens2 = stub.mintTokens('afterreset@example.com')

    const start = Date.now()
    const res2 = await del('/users/me', { Authorization: `Bearer ${tokens2.accessToken}` })
    const elapsed = Date.now() - start

    expect(elapsed).toBeLessThan(2000)
    expect(res2.status).toBe(200)
  })
})

describe('重置流程不泄露邮箱是否已注册 / 替身', () => {
  it('reset_password 用途，已注册邮箱发码返回 200 {resendAfterSeconds:60}', async () => {
    stub.seedUser({ email: 'reg-reset@example.com', password: 'Password1!' })
    const res = await post('/auth/email/send-code', {
      email: 'reg-reset@example.com',
      purpose: 'reset_password' satisfies SendCodePurpose,
    })
    expect(res.status).toBe(200)
    const body = (await res.json()) as unknown
    expect(body).toMatchObject({ resendAfterSeconds: 60 })
  })

  it('reset_password 用途，未注册邮箱发码同样返回 200 {resendAfterSeconds:60}', async () => {
    const res = await post('/auth/email/send-code', {
      email: 'unreg-reset@example.com',
      purpose: 'reset_password' satisfies SendCodePurpose,
    })
    expect(res.status).toBe(200)
    const body = (await res.json()) as unknown
    expect(body).toMatchObject({ resendAfterSeconds: 60 })
  })

  it('register 用途对已注册邮箱仍返回 409', async () => {
    stub.seedUser({ email: 'known3@example.com', password: 'Password1!' })
    const res = await post('/auth/email/send-code', {
      email: 'known3@example.com',
      purpose: 'register' satisfies SendCodePurpose,
    })
    expect(res.status).toBe(409)
  })

  it('未注册邮箱 reset_password 发码后，任意验证码重置得 400 验证码错误或已过期', async () => {
    await post('/auth/email/send-code', {
      email: 'unreg-code@example.com',
      purpose: 'reset_password' satisfies SendCodePurpose,
    })
    const res = await post('/auth/password/reset', {
      email: 'unreg-code@example.com',
      code: 'anythingcode',
      newPassword: 'NewPass1!',
    })
    expect(res.status).toBe(400)
    const body = (await res.json()) as { statusCode: number; message: string }
    expect(body).toMatchObject({ statusCode: 400, message: '验证码错误或已过期' })
  })

  it('已注册邮箱验证码错误重置与未注册邮箱错误响应体逐字相同', async () => {
    stub.seedUser({ email: 'wrongcode2@example.com', password: 'Password1!' })
    stub.issueCode('wrongcode2@example.com', '111111', 'reset_password')
    const resRegistered = await post('/auth/password/reset', {
      email: 'wrongcode2@example.com',
      code: '999999',
      newPassword: 'NewPass1!',
    })
    const resUnreg = await post('/auth/password/reset', {
      email: 'unreg-match@example.com',
      code: '999999',
      newPassword: 'NewPass1!',
    })
    expect(resRegistered.status).toBe(400)
    expect(resUnreg.status).toBe(400)
    const bodyReg = (await resRegistered.json()) as unknown
    const bodyUnreg = (await resUnreg.json()) as unknown
    expect(bodyReg).toEqual(bodyUnreg)
  })
})

describe('用验证码重置密码 / 替身行为', () => {
  it('密码规则先于验证码：abc1234 加错误验证码得 400 密码至少需要 8 位', async () => {
    stub.seedUser({ email: 'pwfirst@example.com', password: 'Password1!' })
    stub.issueCode('pwfirst@example.com', '123456', 'reset_password')
    const res = await post('/auth/password/reset', {
      email: 'pwfirst@example.com',
      code: 'wrongcode',
      newPassword: 'abc1234',
    })
    expect(res.status).toBe(400)
    const body = (await res.json()) as { message: string }
    expect(body.message).toBe('密码至少需要 8 位')
  })

  it('issueCode(email, code, reset_password) 后正确验证码得 200 {success:true}', async () => {
    stub.seedUser({ email: 'resetok@example.com', password: 'Password1!' })
    stub.issueCode('resetok@example.com', '123456', 'reset_password')
    const res = await post('/auth/password/reset', {
      email: 'resetok@example.com',
      code: '123456',
      newPassword: 'NewPass123!',
    })
    expect(res.status).toBe(200)
    const body = (await res.json()) as unknown
    expect(body).toMatchObject({ success: true })
  })

  it('同一验证码再用得 400 验证码错误或已过期', async () => {
    stub.seedUser({ email: 'resetonce@example.com', password: 'Password1!' })
    stub.issueCode('resetonce@example.com', '654321', 'reset_password')
    await post('/auth/password/reset', {
      email: 'resetonce@example.com',
      code: '654321',
      newPassword: 'NewPass123!',
    })
    const res2 = await post('/auth/password/reset', {
      email: 'resetonce@example.com',
      code: '654321',
      newPassword: 'NewPass456!',
    })
    expect(res2.status).toBe(400)
    const body2 = (await res2.json()) as { message: string }
    expect(body2.message).toBe('验证码错误或已过期')
  })

  it('fixedCode 时发码即记码，只对已注册邮箱生效', async () => {
    const fixedStub = await startAuthStub({ fixedCode: '123456' })
    try {
      fixedStub.seedUser({ email: 'fixed@example.com', password: 'Password1!' })
      await fetch(`${fixedStub.baseUrl}/auth/email/send-code`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'fixed@example.com', purpose: 'reset_password' }),
      })
      const resReg = await fetch(`${fixedStub.baseUrl}/auth/password/reset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'fixed@example.com',
          code: '123456',
          newPassword: 'NewPass123!',
        }),
      })
      expect(resReg.status).toBe(200)

      await fetch(`${fixedStub.baseUrl}/auth/email/send-code`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'unreg2@example.com', purpose: 'reset_password' }),
      })
      const resUnreg = await fetch(`${fixedStub.baseUrl}/auth/password/reset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'unreg2@example.com',
          code: '123456',
          newPassword: 'NewPass123!',
        }),
      })
      expect(resUnreg.status).toBe(400)
    } finally {
      await fixedStub.close()
    }
  })

  it('register 用途验证码不能用来重置密码', async () => {
    stub.seedUser({ email: 'wrongpurpose@example.com', password: 'Password1!' })
    stub.issueCode('wrongpurpose@example.com', '999888', 'register')
    const res = await post('/auth/password/reset', {
      email: 'wrongpurpose@example.com',
      code: '999888',
      newPassword: 'NewPass123!',
    })
    expect(res.status).toBe(400)
    const body = (await res.json()) as { message: string }
    expect(body.message).toBe('验证码错误或已过期')
  })

  it('reset_password 用途验证码不能用来注册', async () => {
    stub.issueCode('crosspur@example.com', '555444', 'reset_password')
    const res = await post('/auth/register', {
      email: 'crosspur@example.com',
      code: '555444',
      password: 'Password1!',
      nickname: '小艾',
    })
    expect(res.status).toBe(400)
    const body = (await res.json()) as { message: string }
    expect(body.message).toBe('验证码错误或已过期')
  })
})

describe('重置成功后回到登录页 / 新密码生效且旧密码失效（替身）', () => {
  it('重置后用旧密码登录 401 邮箱或密码错误', async () => {
    stub.seedUser({ email: 'oldpw@example.com', password: 'OldPass1!' })
    stub.issueCode('oldpw@example.com', '123456', 'reset_password')
    await post('/auth/password/reset', {
      email: 'oldpw@example.com',
      code: '123456',
      newPassword: 'NewPass1!',
    })
    const res = await post('/auth/login', { email: 'oldpw@example.com', password: 'OldPass1!' })
    expect(res.status).toBe(401)
    const body = (await res.json()) as { message: string }
    expect(body.message).toBe('邮箱或密码错误')
  })

  it('重置后用新密码登录 200', async () => {
    stub.seedUser({ email: 'newpw@example.com', password: 'OldPass1!' })
    stub.issueCode('newpw@example.com', '123456', 'reset_password')
    await post('/auth/password/reset', {
      email: 'newpw@example.com',
      code: '123456',
      newPassword: 'NewPass1!',
    })
    const res = await post('/auth/login', { email: 'newpw@example.com', password: 'NewPass1!' })
    expect(res.status).toBe(200)
  })

  it('重置前签发的令牌重置后得 401', async () => {
    stub.seedUser({ email: 'token@example.com', password: 'OldPass1!' })
    const tokens = stub.mintTokens('token@example.com')
    stub.issueCode('token@example.com', '123456', 'reset_password')
    await post('/auth/password/reset', {
      email: 'token@example.com',
      code: '123456',
      newPassword: 'NewPass1!',
    })
    const res = await get('/users/me', { Authorization: `Bearer ${tokens.accessToken}` })
    expect(res.status).toBe(401)
  })
})

describe('请求记录 / resetPassword', () => {
  it('重置请求的 stub.requests 项含 op: resetPassword、请求头与请求体', async () => {
    stub.seedUser({ email: 'reclog@example.com', password: 'Password1!' })
    stub.issueCode('reclog@example.com', '123456', 'reset_password')
    await post(
      '/auth/password/reset',
      { email: 'reclog@example.com', code: '123456', newPassword: 'NewPass1!' },
      { 'X-Custom-Header': 'track-me' },
    )
    const req = stub.requests.find((r) => r.op === 'resetPassword')
    expect(req).toBeDefined()
    expect(req?.headers['x-custom-header']).toBe('track-me')
    expect(req?.body).toMatchObject({ email: 'reclog@example.com', code: '123456' })
  })
})

describe('认证服务替身契约 / 昵称规则与真实服务一致', () => {
  it('缺少昵称字段 → 400 昵称规则数组', async () => {
    stub.issueCode('nn-missing@example.com', '123456')
    const res = await post('/auth/register', {
      email: 'nn-missing@example.com',
      code: '123456',
      password: 'Password1!',
    })
    expect(res.status).toBe(400)
    const body = (await res.json()) as { statusCode: number; message: string[]; error: string }
    expect(body).toMatchObject({
      statusCode: 400,
      message: ['名字需要 1 到 20 个字符，不能包含换行'],
      error: 'Bad Request',
    })
  })

  it("空字符串昵称 '' → 400 昵称规则数组", async () => {
    stub.issueCode('nn-empty@example.com', '123456')
    const res = await post('/auth/register', {
      email: 'nn-empty@example.com',
      code: '123456',
      password: 'Password1!',
      nickname: '',
    })
    expect(res.status).toBe(400)
    const body = (await res.json()) as { statusCode: number; message: string[]; error: string }
    expect(body).toMatchObject({
      statusCode: 400,
      message: ['名字需要 1 到 20 个字符，不能包含换行'],
      error: 'Bad Request',
    })
  })

  it("纯空格昵称 '   ' → 400 昵称规则数组", async () => {
    stub.issueCode('nn-spaces@example.com', '123456')
    const res = await post('/auth/register', {
      email: 'nn-spaces@example.com',
      code: '123456',
      password: 'Password1!',
      nickname: '   ',
    })
    expect(res.status).toBe(400)
    const body = (await res.json()) as { statusCode: number; message: string[]; error: string }
    expect(body).toMatchObject({
      statusCode: 400,
      message: ['名字需要 1 到 20 个字符，不能包含换行'],
      error: 'Bad Request',
    })
  })

  it('21 个汉字昵称 → 400 昵称规则数组', async () => {
    stub.issueCode('nn-long@example.com', '123456')
    const res = await post('/auth/register', {
      email: 'nn-long@example.com',
      code: '123456',
      password: 'Password1!',
      nickname: '汉'.repeat(21),
    })
    expect(res.status).toBe(400)
    const body = (await res.json()) as { statusCode: number; message: string[]; error: string }
    expect(body).toMatchObject({
      statusCode: 400,
      message: ['名字需要 1 到 20 个字符，不能包含换行'],
      error: 'Bad Request',
    })
  })

  it('昵称中间含 U+2028 → 400 昵称规则数组', async () => {
    stub.issueCode('nn-ls@example.com', '123456')
    const res = await post('/auth/register', {
      email: 'nn-ls@example.com',
      code: '123456',
      password: 'Password1!',
      nickname: '小' + String.fromCodePoint(0x2028) + '艾',
    })
    expect(res.status).toBe(400)
    const body = (await res.json()) as { statusCode: number; message: string[]; error: string }
    expect(body).toMatchObject({
      statusCode: 400,
      message: ['名字需要 1 到 20 个字符，不能包含换行'],
      error: 'Bad Request',
    })
  })

  it('昵称中间含换行符 → 400 昵称规则数组', async () => {
    stub.issueCode('nn-lf@example.com', '123456')
    const res = await post('/auth/register', {
      email: 'nn-lf@example.com',
      code: '123456',
      password: 'Password1!',
      nickname: '小\n艾',
    })
    expect(res.status).toBe(400)
    const body = (await res.json()) as { statusCode: number; message: string[]; error: string }
    expect(body).toMatchObject({
      statusCode: 400,
      message: ['名字需要 1 到 20 个字符，不能包含换行'],
      error: 'Bad Request',
    })
  })

  it("20 个 emoji '😀'.repeat(20) → 201", async () => {
    stub.issueCode('nn-emoji@example.com', '123456')
    const res = await post('/auth/register', {
      email: 'nn-emoji@example.com',
      code: '123456',
      password: 'Password1!',
      nickname: '😀'.repeat(20),
    })
    expect(res.status).toBe(201)
  })

  it("首尾空格 '  小艾  ' → 201 且 user.nickname === '小艾'", async () => {
    stub.issueCode('nn-trim@example.com', '123456')
    const res = await post('/auth/register', {
      email: 'nn-trim@example.com',
      code: '123456',
      password: 'Password1!',
      nickname: '  小艾  ',
    })
    expect(res.status).toBe(201)
    const body = (await res.json()) as { user: { nickname: string } }
    expect(body.user.nickname).toBe('小艾')
  })

  it("末尾 U+2028 '小艾' + String.fromCodePoint(0x2028) → 201 且 user.nickname === '小艾'", async () => {
    stub.issueCode('nn-trail@example.com', '123456')
    const res = await post('/auth/register', {
      email: 'nn-trail@example.com',
      code: '123456',
      password: 'Password1!',
      nickname: '小艾' + String.fromCodePoint(0x2028),
    })
    expect(res.status).toBe(201)
    const body = (await res.json()) as { user: { nickname: string } }
    expect(body.user.nickname).toBe('小艾')
  })

  it('顺序：昵称不合格且密码 weak → 返回昵称数组（不是密码文案）', async () => {
    stub.issueCode('nn-order1@example.com', '123456')
    const res = await post('/auth/register', {
      email: 'nn-order1@example.com',
      code: '123456',
      password: 'weak',
    })
    expect(res.status).toBe(400)
    const body = (await res.json()) as { message: unknown }
    expect(body.message).toEqual(['名字需要 1 到 20 个字符，不能包含换行'])
  })

  it('顺序：昵称合格、密码 weak、验证码错误 → 返回密码文案', async () => {
    const res = await post('/auth/register', {
      email: 'nn-order2@example.com',
      code: 'wrong-code',
      password: 'weak',
      nickname: '小艾',
    })
    expect(res.status).toBe(400)
    const body = (await res.json()) as { message: unknown }
    expect(typeof body.message).toBe('string')
    expect(body.message).not.toEqual(['名字需要 1 到 20 个字符，不能包含换行'])
    expect(body.message).toBe('密码至少需要 8 位')
  })
})
