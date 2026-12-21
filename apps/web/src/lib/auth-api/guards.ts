// Shape guards for mysecretary API responses. Returns null on mismatch; never throws.
import type { AuthSession, AuthTokens, CurrentUser, AuthUser } from './types'

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function isString(v: unknown): v is string {
  return typeof v === 'string'
}

function isNumber(v: unknown): v is number {
  return typeof v === 'number'
}

function isStringOrNull(v: unknown): v is string | null {
  return v === null || isString(v)
}

function parseAuthUser(v: unknown): AuthUser | null {
  if (!isObject(v)) return null
  if (!isString(v['id'])) return null
  if (!isString(v['nickname'])) return null
  if (!isStringOrNull(v['avatarUrl'])) return null
  if (!isString(v['timezone'])) return null
  return {
    id: v['id'],
    nickname: v['nickname'],
    avatarUrl: v['avatarUrl'],
    timezone: v['timezone'],
  }
}

export function parseSendCode(body: unknown): { resendAfterSeconds: number } | null {
  if (!isObject(body)) return null
  if (!isNumber(body['resendAfterSeconds'])) return null
  return { resendAfterSeconds: body['resendAfterSeconds'] }
}

// Only keeps id, nickname, avatarUrl, timezone; ignores extra fields like voiceReplyEnabled
export function parseAuthSession(body: unknown): AuthSession | null {
  if (!isObject(body)) return null
  if (!isString(body['accessToken'])) return null
  if (!isString(body['refreshToken'])) return null
  if (typeof body['isNew'] !== 'boolean') return null
  const user = parseAuthUser(body['user'])
  if (!user) return null
  return {
    accessToken: body['accessToken'],
    refreshToken: body['refreshToken'],
    isNew: body['isNew'],
    user,
  }
}

export function parseTokens(body: unknown): AuthTokens | null {
  if (!isObject(body)) return null
  if (!isString(body['accessToken'])) return null
  if (!isString(body['refreshToken'])) return null
  return { accessToken: body['accessToken'], refreshToken: body['refreshToken'] }
}

export function parseCurrentUser(body: unknown): CurrentUser | null {
  if (!isObject(body)) return null
  const user = parseAuthUser(body)
  if (!user) return null
  if (!isString(body['createdAt'])) return null
  return { ...user, createdAt: body['createdAt'] }
}

export function parseLegalVersion(
  body: unknown,
): { termsVersion: string | null; privacyVersion: string | null } | null {
  if (!isObject(body)) return null
  if (!('termsVersion' in body)) return null
  if (!('privacyVersion' in body)) return null
  if (!isStringOrNull(body['termsVersion'])) return null
  if (!isStringOrNull(body['privacyVersion'])) return null
  return { termsVersion: body['termsVersion'], privacyVersion: body['privacyVersion'] }
}

export function parseLegalDocument(body: unknown): { version: string; html: string } | null {
  if (!isObject(body)) return null
  if (!isString(body['version'])) return null
  if (!isString(body['html'])) return null
  return { version: body['version'], html: body['html'] }
}

export function parseSuccess(body: unknown): { success: true } | null {
  if (!isObject(body)) return null
  if (body['success'] !== true) return null
  return { success: true }
}
