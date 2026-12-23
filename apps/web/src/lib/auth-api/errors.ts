import type { ApiError, AuthOperation } from './types'

export const UNAVAILABLE_MESSAGE = '服务暂时不可用，请稍后重试'
export const INVALID_INPUT_MESSAGE = '请检查输入内容是否完整、格式是否正确'
export const THROTTLED_MESSAGE = '操作太频繁，请稍后再试'

// Service texts used only for recognition; never shown to the user
export const NICKNAME_INVALID_MESSAGES = [
  '名字需要 1 到 20 个字符，不能包含换行',
  "Names must be 1 to 20 characters and can't contain line breaks",
] as const

// Page's own copy shown under the nickname field
export const NICKNAME_REJECTED_MESSAGE = '昵称需要 1 到 20 个字符，不能包含换行'

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function extractMessage(body: unknown): string | string[] | null {
  if (!isObject(body)) return null
  const m = body['message']
  if (typeof m === 'string') return m
  if (Array.isArray(m) && m.every((x) => typeof x === 'string')) return m as string[]
  return null
}

function extractRetryAfter(body: unknown): number | undefined {
  if (!isObject(body)) return undefined
  const v = body['retryAfterSeconds']
  if (typeof v === 'number') return v
  return undefined
}

export function normalizeError(input: {
  operation: AuthOperation
  status: number | null
  body: unknown
  cause?: 'timeout' | 'network'
}): ApiError {
  const { operation, status, body, cause } = input

  // 1. Network/timeout cause → unavailable
  if (cause === 'timeout' || cause === 'network') {
    return { kind: 'unavailable', status: null, message: UNAVAILABLE_MESSAGE }
  }

  // 2. 401 for me/refresh/agree/deleteAccount → unauthorized
  if (
    status === 401 &&
    (operation === 'me' ||
      operation === 'refresh' ||
      operation === 'agree' ||
      operation === 'deleteAccount')
  ) {
    const msg = extractMessage(body)
    return {
      kind: 'unauthorized',
      status: 401,
      message: typeof msg === 'string' ? msg : UNAVAILABLE_MESSAGE,
    }
  }

  // 3. 429 with ThrottlerException → rate_limited with generic message
  if (status === 429) {
    const msg = extractMessage(body)
    if (typeof msg === 'string' && msg.includes('ThrottlerException')) {
      return { kind: 'rate_limited', status: 429, message: THROTTLED_MESSAGE }
    }
    // 4. 429 with Chinese message → rate_limited, message unchanged
    if (typeof msg === 'string') {
      return {
        kind: 'rate_limited',
        status: 429,
        message: msg,
        retryAfterSeconds: extractRetryAfter(body),
      }
    }
    return { kind: 'rate_limited', status: 429, message: THROTTLED_MESSAGE }
  }

  // 4.5. register 400 with a known nickname-rejection text → show it under the nickname field
  if (operation === 'register' && status === 400) {
    const msg = extractMessage(body)
    const texts = Array.isArray(msg) ? msg : typeof msg === 'string' ? [msg] : []
    const hit = texts.some((t) => (NICKNAME_INVALID_MESSAGES as readonly string[]).includes(t))
    if (hit) {
      return {
        kind: 'business',
        status: 400,
        message: NICKNAME_REJECTED_MESSAGE,
        field: 'nickname',
      }
    }
  }

  // 5. 4xx with string message → business (401 for other ops → business)
  if (status !== null && status >= 400 && status < 500) {
    const msg = extractMessage(body)
    if (typeof msg === 'string') {
      return { kind: 'business', status, message: msg }
    }
    // 4xx with array message → validation
    if (Array.isArray(msg)) {
      return { kind: 'validation', status, message: INVALID_INPUT_MESSAGE }
    }
    return { kind: 'unavailable', status, message: UNAVAILABLE_MESSAGE }
  }

  // 6. sendCode 503 with string message → show it as-is (unavailable kind but original message)
  if (status === 503 && operation === 'sendCode') {
    const msg = extractMessage(body)
    if (typeof msg === 'string') {
      return { kind: 'unavailable', status: 503, message: msg }
    }
  }

  // 7. Everything else → unavailable
  return { kind: 'unavailable', status, message: UNAVAILABLE_MESSAGE }
}
