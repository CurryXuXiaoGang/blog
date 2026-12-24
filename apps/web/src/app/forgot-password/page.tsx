import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getAuthApi } from '@/lib/auth-api'
import { getSessionUser } from '@/lib/session'
import { getNextCookieJar, getCallContext } from '@/lib/session/next'
import { ResetPasswordForm, sanitizeNextPath } from '@/features/account'

export const metadata: Metadata = {
  robots: { index: false },
}

type SearchParams = Promise<Record<string, string | string[] | undefined>>

interface PageProps {
  searchParams: SearchParams
}

export default async function ForgotPasswordPage({ searchParams }: PageProps) {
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

  return (
    <div>
      <h1>重置密码</h1>
      <ResetPasswordForm next={cleanNext !== '/' ? cleanNext : undefined} />
    </div>
  )
}
