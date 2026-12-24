import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getAuthApi } from '@/lib/auth-api'
import { getSessionUser } from '@/lib/session'
import { getNextCookieJar, getCallContext } from '@/lib/session/next'
import { LoginForm, sanitizeNextPath } from '@/features/account'

export const metadata: Metadata = {
  robots: { index: false },
}

type SearchParams = Promise<Record<string, string | string[] | undefined>>

interface PageProps {
  searchParams: SearchParams
}

export default async function LoginPage({ searchParams }: PageProps) {
  const params = await searchParams
  const rawNext = typeof params['next'] === 'string' ? params['next'] : undefined
  const cleanNext = sanitizeNextPath(rawNext)

  const jar = await getNextCookieJar()
  const ctx = await getCallContext()
  const api = getAuthApi()
  const session = await getSessionUser({ api, jar, ctx })

  if (session.status === 'authenticated') {
    redirect(cleanNext)
  }

  const rawReset = typeof params['reset'] === 'string' ? params['reset'] : undefined
  const isReset = rawReset === '1'

  // password-reset takes precedence over login-required
  const notice: 'login-required' | 'password-reset' | undefined = isReset
    ? 'password-reset'
    : cleanNext !== '/'
      ? 'login-required'
      : undefined

  return (
    <div>
      <h1>登录</h1>
      <LoginForm notice={notice} next={cleanNext !== '/' ? cleanNext : undefined} />
    </div>
  )
}
