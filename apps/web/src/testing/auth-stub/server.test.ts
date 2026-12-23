// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { startAuthStub } from './server'
import type { AuthStub } from './server'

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
