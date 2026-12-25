import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'
import { getAuthApi } from '@/lib/auth-api'
import { getSessionUser } from '@/lib/session'
import { getNextCookieJar, getCallContext } from '@/lib/session/next'
import { LogoutButton } from '@/features/account/components/LogoutButton'
import { DeleteAccountPanel } from '@/features/account/components/DeleteAccountPanel'
import { RetryLink } from '@/components/RetryLink'
import styles from './account.module.css'

// Page must not be statically rendered; session differs per visitor (D3).
export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  robots: { index: false },
}

export default async function AccountPage() {
  const jar = await getNextCookieJar()
  const ctx = await getCallContext()
  const api = getAuthApi()

  // Page self-validates; does not trust the proxy layer (D3).
  const session = await getSessionUser({ api, jar, ctx })

  if (session.status === 'anonymous') {
    redirect('/login?next=%2Faccount')
  }

  if (session.status === 'unavailable') {
    // Race between proxy and page — render inline unavailable notice (D17).
    return (
      <div className={styles.container}>
        <h1>账号</h1>
        <p>服务暂时不可用，请稍后重试</p>
        <Suspense>
          <RetryLink />
        </Suspense>
      </div>
    )
  }

  return (
    <div className={styles.container}>
      <h1>账号</h1>
      <p className={styles.nickname}>{session.user.nickname}</p>
      <LogoutButton />
      <DeleteAccountPanel />
    </div>
  )
}
