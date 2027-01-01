/**
 * The signed-in reader's API as the article and /me pages see it: renewing an expired login once,
 * with every outcome put into one of a few kinds.
 */
import type { ProblemDetails } from '@/lib/api-client'
import { renewalMark, renewSession } from '@/lib/login'

export type ReaderFailure =
  | {
      kind:
        | 'login_required'
        | 'unavailable'
        | 'network'
        | 'blocked'
        | 'nickname_required'
        | 'not_found'
        | 'server'
    }
  | { kind: 'rate_limited'; seconds: number }
  | { kind: 'refused'; code: string }

export type ReaderResult<T> = { ok: true; data: T } | { ok: false; failure: ReaderFailure }

/** Spread into the call of the generated client. */
export type ReaderCallOptions = { baseUrl: string; signal: AbortSignal }

/** What the generated client resolves to; without a response the request got no answer. */
type Outcome<T> = { data?: T; error?: unknown; response?: Response }

// Same origin, so the browser sends the login cookie by itself. Built anew for every attempt,
// because a timeout signal starts counting when it is made.
const options = (): ReaderCallOptions => ({ baseUrl: '', signal: AbortSignal.timeout(10000) })

function classify(response: Response, error: unknown): ReaderFailure {
  // A forwarding failure answers with plain text, which has none of these.
  const { code, retryAfterSeconds } = (error ?? {}) as Partial<ProblemDetails>
  const { status, headers } = response
  if (status === 429) {
    // A proxy in front of the API may give neither; a minute is the shortest window.
    const seconds = retryAfterSeconds ?? (Number(headers.get('Retry-After')) || 60)
    return { kind: 'rate_limited', seconds }
  }
  if (status === 503 && code === 'auth_unavailable') return { kind: 'unavailable' }
  if (status === 404) return { kind: 'not_found' }
  // It did not arrive in time: to the page, a slow network like any other.
  if (status === 408) return { kind: 'network' }
  if (code === 'blocked' || code === 'nickname_required') return { kind: code }
  if (status < 500 && code) return { kind: 'refused', code }
  return { kind: 'server' }
}

export async function callReader<T>(
  authUrl: string,
  call: (options: ReaderCallOptions) => Promise<Outcome<T>>,
): Promise<ReaderResult<T>> {
  const failed = (failure: ReaderFailure) => ({ ok: false, failure }) as const
  const mark = renewalMark()
  let outcome = await call(options())
  if (outcome.response?.status === 401) {
    const renewal = await renewSession(authUrl, mark)
    if (renewal !== 'renewed') return failed({ kind: renewal })
    outcome = await call(options())
    // Still refused with a fresh login: the account may be gone. Logging in again is what is left.
    if (outcome.response?.status === 401) return failed({ kind: 'login_required' })
  }
  const { data, error, response } = outcome
  // A success whose body never arrived in full is no answer either.
  if (!response || (response.ok && error !== undefined)) return failed({ kind: 'network' })
  if (!response.ok) return failed(classify(response, error))
  return { ok: true, data: data as T }
}
