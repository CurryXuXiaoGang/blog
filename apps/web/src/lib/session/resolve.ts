import type { AuthApi, CallContext, CurrentUser } from '@/lib/auth-api'
import { type CookieJar, ACCESS_COOKIE } from './cookies'

export type SessionResult =
  | { status: 'authenticated'; user: CurrentUser }
  | { status: 'anonymous' }
  | { status: 'unavailable' }

// No access cookie → anonymous without making any request; 401 → anonymous; network failure → unavailable
export async function getSessionUser(deps: {
  api: AuthApi
  jar: CookieJar
  ctx: CallContext
}): Promise<SessionResult> {
  const { api, jar, ctx } = deps

  const accessToken = jar.get(ACCESS_COOKIE)
  if (!accessToken) return { status: 'anonymous' }

  const result = await api.me(accessToken, ctx)

  if (result.ok) return { status: 'authenticated', user: result.value }

  if (result.error.kind === 'unauthorized') return { status: 'anonymous' }

  return { status: 'unavailable' }
}
