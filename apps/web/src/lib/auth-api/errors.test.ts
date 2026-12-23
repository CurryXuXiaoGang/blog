// @vitest-environment node
import { describe, it, expect } from 'vitest'
import {
  normalizeError,
  UNAVAILABLE_MESSAGE,
  INVALID_INPUT_MESSAGE,
  THROTTLED_MESSAGE,
  NICKNAME_INVALID_MESSAGES,
  NICKNAME_REJECTED_MESSAGE,
} from './errors'

describe('normalizeError', () => {
  it('认证服务异常时的表现 / login 401 业务消息原样', () => {
    const result = normalizeError({
      operation: 'login',
      status: 401,
      body: { message: '邮箱或密码错误' },
    })
    expect(result.kind).toBe('business')
    expect(result.message).toBe('邮箱或密码错误')
    expect(result.status).toBe(401)
  })

  it('认证服务异常时的表现 / register 400 message 数组归一为 INVALID_INPUT_MESSAGE', () => {
    const result = normalizeError({
      operation: 'register',
      status: 400,
      body: { message: ['email must be an email'] },
    })
    expect(result.kind).toBe('validation')
    expect(result.message).toBe(INVALID_INPUT_MESSAGE)
  })

  it('认证请求来源限流 / login 429 带 retryAfterSeconds', () => {
    const result = normalizeError({
      operation: 'login',
      status: 429,
      body: {
        message: '登录失败次数过多，账号已临时锁定，请 15 分钟后再试',
        retryAfterSeconds: 900,
      },
    })
    expect(result.kind).toBe('rate_limited')
    expect(result.message).toBe('登录失败次数过多，账号已临时锁定，请 15 分钟后再试')
    expect(result.retryAfterSeconds).toBe(900)
  })

  it('认证请求来源限流 / sendCode 429 带 retryAfterSeconds', () => {
    const result = normalizeError({
      operation: 'sendCode',
      status: 429,
      body: { message: '该邮箱发送验证码次数过多，请稍后再试', retryAfterSeconds: 1800 },
    })
    expect(result.kind).toBe('rate_limited')
    expect(result.message).toBe('该邮箱发送验证码次数过多，请稍后再试')
    expect(result.retryAfterSeconds).toBe(1800)
  })

  it('认证请求来源限流 / login 429 ThrottlerException 归一为 THROTTLED_MESSAGE', () => {
    const result = normalizeError({
      operation: 'login',
      status: 429,
      body: { statusCode: 429, message: 'ThrottlerException: Too Many Requests' },
    })
    expect(result.kind).toBe('rate_limited')
    expect(result.message).toBe(THROTTLED_MESSAGE)
  })

  it('认证服务异常时的表现 / sendCode 503 邮件失败消息原样', () => {
    const result = normalizeError({
      operation: 'sendCode',
      status: 503,
      body: { message: '邮件发送失败，请稍后重试' },
    })
    expect(result.kind).toBe('unavailable')
    expect(result.message).toBe('邮件发送失败，请稍后重试')
  })

  it('认证服务异常时的表现 / register 503 归一为 UNAVAILABLE_MESSAGE', () => {
    const result = normalizeError({
      operation: 'register',
      status: 503,
      body: { message: '邮件发送失败，请稍后重试' },
    })
    expect(result.kind).toBe('unavailable')
    expect(result.message).toBe(UNAVAILABLE_MESSAGE)
  })

  it('认证服务异常时的表现 / login 500 归一为 unavailable', () => {
    const result = normalizeError({ operation: 'login', status: 500, body: null })
    expect(result.kind).toBe('unavailable')
    expect(result.message).toBe(UNAVAILABLE_MESSAGE)
  })

  it('认证服务异常时的表现 / 认证服务无响应时超时 cause timeout', () => {
    const result = normalizeError({
      operation: 'login',
      status: null,
      body: null,
      cause: 'timeout',
    })
    expect(result.kind).toBe('unavailable')
    expect(result.message).toBe(UNAVAILABLE_MESSAGE)
  })

  it('认证服务异常时的表现 / 登录时认证服务不可达 cause network', () => {
    const result = normalizeError({
      operation: 'login',
      status: null,
      body: null,
      cause: 'network',
    })
    expect(result.kind).toBe('unavailable')
    expect(result.message).toBe(UNAVAILABLE_MESSAGE)
  })

  it('me 401 归一为 unauthorized', () => {
    const result = normalizeError({
      operation: 'me',
      status: 401,
      body: { message: 'token 无效或已过期' },
    })
    expect(result.kind).toBe('unauthorized')
  })

  it('refresh 401 归一为 unauthorized', () => {
    const result = normalizeError({
      operation: 'refresh',
      status: 401,
      body: { message: 'refresh token 已过期，请重新登录' },
    })
    expect(result.kind).toBe('unauthorized')
  })

  it('deleteAccount 401 归一为 unauthorized', () => {
    const result = normalizeError({
      operation: 'deleteAccount',
      status: 401,
      body: { message: 'x' },
    })
    expect(result.kind).toBe('unauthorized')
  })

  it('认证服务异常时的表现 / login 502 HTML body 归一为 UNAVAILABLE_MESSAGE 不抛异常', () => {
    const result = normalizeError({
      operation: 'login',
      status: 502,
      body: '<html><body>Bad Gateway</body></html>',
    })
    expect(result.kind).toBe('unavailable')
    expect(result.message).toBe(UNAVAILABLE_MESSAGE)
  })

  it('认证服务异常时的表现 / login 504 空串 body 归一为 UNAVAILABLE_MESSAGE 不抛异常', () => {
    const result = normalizeError({ operation: 'login', status: 504, body: '' })
    expect(result.kind).toBe('unavailable')
    expect(result.message).toBe(UNAVAILABLE_MESSAGE)
  })
})

describe('认证服务拒绝昵称时就地提示', () => {
  it('register 400 body.message 数组含中文昵称拒绝文案 → field:nickname, NICKNAME_REJECTED_MESSAGE', () => {
    const result = normalizeError({
      operation: 'register',
      status: 400,
      body: {
        statusCode: 400,
        message: [NICKNAME_INVALID_MESSAGES[0]],
        error: 'Bad Request',
      },
    })
    expect(result.kind).toBe('business')
    expect(result.status).toBe(400)
    expect(result.message).toBe(NICKNAME_REJECTED_MESSAGE)
    expect(result.message).not.toContain('名字')
    expect(result.field).toBe('nickname')
  })

  it('register 400 body.message 字符串等于中文昵称拒绝文案 → field:nickname', () => {
    const result = normalizeError({
      operation: 'register',
      status: 400,
      body: { statusCode: 400, message: NICKNAME_INVALID_MESSAGES[0] },
    })
    expect(result.kind).toBe('business')
    expect(result.field).toBe('nickname')
    expect(result.message).toBe(NICKNAME_REJECTED_MESSAGE)
  })

  it('register 400 body.message 数组含英文昵称拒绝文案 → field:nickname', () => {
    const result = normalizeError({
      operation: 'register',
      status: 400,
      body: { statusCode: 400, message: [NICKNAME_INVALID_MESSAGES[1]] },
    })
    expect(result.kind).toBe('business')
    expect(result.field).toBe('nickname')
    expect(result.message).toBe(NICKNAME_REJECTED_MESSAGE)
  })

  it('register 400 body.message 数组含邮箱错误与昵称拒绝文案 → field:nickname', () => {
    const result = normalizeError({
      operation: 'register',
      status: 400,
      body: {
        statusCode: 400,
        message: [
          'email must be shorter than or equal to 320 characters',
          NICKNAME_INVALID_MESSAGES[0],
        ],
      },
    })
    expect(result.kind).toBe('business')
    expect(result.field).toBe('nickname')
    expect(result.message).toBe(NICKNAME_REJECTED_MESSAGE)
  })

  it('register 400 body.message 数组仅含邮箱错误 → 无 field（保持 INVALID_INPUT_MESSAGE）', () => {
    const result = normalizeError({
      operation: 'register',
      status: 400,
      body: { message: ['email must be shorter than or equal to 320 characters'] },
    })
    expect(result.kind).toBe('validation')
    expect(result.message).toBe(INVALID_INPUT_MESSAGE)
    expect(result.field).toBeUndefined()
  })

  it('register 400 body.message 字符串为验证码错误 → 无 field', () => {
    const result = normalizeError({
      operation: 'register',
      status: 400,
      body: { message: '验证码错误或已过期' },
    })
    expect(result.kind).toBe('business')
    expect(result.field).toBeUndefined()
  })

  it('login 400 body.message 含昵称拒绝文案 → 无 field（login 操作不识别）', () => {
    const result = normalizeError({
      operation: 'login',
      status: 400,
      body: { message: NICKNAME_INVALID_MESSAGES[0] },
    })
    expect(result.field).toBeUndefined()
  })
})
