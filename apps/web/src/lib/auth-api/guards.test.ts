// @vitest-environment node
import { describe, it, expect } from 'vitest'
import {
  parseSendCode,
  parseAuthSession,
  parseTokens,
  parseCurrentUser,
  parseLegalVersion,
  parseLegalDocument,
  parseSuccess,
} from './guards'
import {
  sendCodeSample,
  authSessionSample,
  tokensSample,
  currentUserSample,
  legalVersionSample,
  legalDocumentSample,
  successSample,
} from './samples'

describe('parseSendCode', () => {
  it('样例返回值', () => {
    expect(parseSendCode(sendCodeSample)).toEqual({ resendAfterSeconds: 60 })
  })
  it('缺字段返回 null', () => {
    expect(parseSendCode({})).toBeNull()
  })
  it('字段类型不对返回 null', () => {
    expect(parseSendCode({ resendAfterSeconds: 'x' })).toBeNull()
  })
  it('null 返回 null 不抛', () => {
    expect(parseSendCode(null)).toBeNull()
  })
  it('数组返回 null', () => {
    expect(parseSendCode([])).toBeNull()
  })
})

describe('parseAuthSession', () => {
  it('样例返回值', () => {
    const result = parseAuthSession(authSessionSample)
    expect(result).not.toBeNull()
    expect(result?.accessToken).toEqual(authSessionSample.accessToken)
    expect(result?.refreshToken).toEqual(authSessionSample.refreshToken)
    expect(result?.isNew).toEqual(authSessionSample.isNew)
    expect(result?.user.id).toBeTruthy()
    expect(result?.user.nickname).toBeTruthy()
  })
  it('带额外字段时只保留 4 个用户字段', () => {
    const withExtra = {
      ...authSessionSample,
      user: {
        ...authSessionSample.user,
        voiceReplyEnabled: true,
        nightSummaryTime: '22:00',
        morningGreetingTime: '08:00',
        sleepStartTime: '23:00',
        sleepEndTime: '07:00',
        workStartTime: '09:00',
        workEndTime: '18:00',
      },
    }
    const result = parseAuthSession(withExtra)
    expect(result).not.toBeNull()
    expect(result?.user).toEqual({
      id: authSessionSample.user.id,
      nickname: authSessionSample.user.nickname,
      avatarUrl: authSessionSample.user.avatarUrl,
      timezone: authSessionSample.user.timezone,
    })
    expect(Object.keys(result?.user ?? {})).toHaveLength(4)
  })
  it('缺字段返回 null', () => {
    expect(parseAuthSession({ accessToken: 'x' })).toBeNull()
  })
  it('null 返回 null 不抛', () => {
    expect(parseAuthSession(null)).toBeNull()
  })
  it('数组返回 null', () => {
    expect(parseAuthSession([])).toBeNull()
  })
})

describe('parseTokens', () => {
  it('样例返回值', () => {
    expect(parseTokens(tokensSample)).toEqual({
      accessToken: tokensSample.accessToken,
      refreshToken: tokensSample.refreshToken,
    })
  })
  it('缺字段返回 null', () => {
    expect(parseTokens({ accessToken: 'x' })).toBeNull()
  })
  it('null 返回 null', () => {
    expect(parseTokens(null)).toBeNull()
  })
  it('数组返回 null', () => {
    expect(parseTokens([])).toBeNull()
  })
})

describe('parseCurrentUser', () => {
  it('样例返回值', () => {
    const result = parseCurrentUser(currentUserSample)
    expect(result?.id).toEqual(currentUserSample.id)
    expect(result?.nickname).toEqual(currentUserSample.nickname)
    expect(result?.createdAt).toEqual(currentUserSample.createdAt)
  })
  it('缺字段返回 null', () => {
    expect(parseCurrentUser({ id: 'x' })).toBeNull()
  })
  it('null 返回 null', () => {
    expect(parseCurrentUser(null)).toBeNull()
  })
  it('字段类型不对返回 null', () => {
    expect(parseCurrentUser({ ...currentUserSample, id: 123 })).toBeNull()
  })
  it('数组返回 null', () => {
    expect(parseCurrentUser([])).toBeNull()
  })
})

describe('parseLegalVersion', () => {
  it('样例返回值', () => {
    expect(parseLegalVersion(legalVersionSample)).toEqual(legalVersionSample)
  })
  it('null termsVersion/privacyVersion 合法', () => {
    expect(parseLegalVersion({ termsVersion: null, privacyVersion: null })).toEqual({
      termsVersion: null,
      privacyVersion: null,
    })
  })
  it('缺字段返回 null', () => {
    expect(parseLegalVersion({})).toBeNull()
  })
  it('null 返回 null', () => {
    expect(parseLegalVersion(null)).toBeNull()
  })
  it('数组返回 null', () => {
    expect(parseLegalVersion([])).toBeNull()
  })
})

describe('parseLegalDocument', () => {
  it('样例返回值', () => {
    expect(parseLegalDocument(legalDocumentSample)).toEqual(legalDocumentSample)
  })
  it('缺字段返回 null', () => {
    expect(parseLegalDocument({ version: '1.0' })).toBeNull()
  })
  it('null 返回 null', () => {
    expect(parseLegalDocument(null)).toBeNull()
  })
  it('字段类型不对返回 null', () => {
    expect(parseLegalDocument({ version: 1, html: '<p></p>' })).toBeNull()
  })
  it('数组返回 null', () => {
    expect(parseLegalDocument([])).toBeNull()
  })
})

describe('parseSuccess', () => {
  it('样例返回值', () => {
    expect(parseSuccess(successSample)).toEqual({ success: true })
  })
  it('缺字段返回 null', () => {
    expect(parseSuccess({})).toBeNull()
  })
  it('success false 返回 null', () => {
    expect(parseSuccess({ success: false })).toBeNull()
  })
  it('null 返回 null', () => {
    expect(parseSuccess(null)).toBeNull()
  })
  it('数组返回 null', () => {
    expect(parseSuccess([])).toBeNull()
  })
})
