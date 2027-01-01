'use client'

import { useCallback, useMemo } from 'react'
import { writeStyles as styles } from '@/features/post-authoring'
import { createAdminApi } from '@/lib/admin-api'
import { useAdminText } from './useAdminText'
import { useRead } from './useRead'

/** On the writing page, for the site owner only: nobody else's page draws this. */
export default function AdminEntry({ authUrl }: { authUrl: string }) {
  const api = useMemo(() => createAdminApi(authUrl), [authUrl])
  const { result } = useRead(useCallback(() => api.site(), [api]))
  const t = useAdminText()
  const waiting = result?.ok ? result.data.pendingPosts : 0
  return (
    // A plain link: the admin pages come with response headers of their own.
    <a className={styles.button} href="/write/admin">
      {t('admin')}
      {waiting > 0 && <span className={styles.badge}>{t('waitingCount', { n: waiting })}</span>}
    </a>
  )
}
