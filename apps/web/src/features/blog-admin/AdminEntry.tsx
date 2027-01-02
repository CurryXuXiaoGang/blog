'use client'

import { useCallback, useMemo } from 'react'
import { writeStyles as styles } from '@/features/post-authoring'
import { createAdminApi } from '@/lib/admin-api'
import { useI18n } from '@/lib/i18n/LanguageProvider'
import { enEntry, zhEntry } from './entryMessages'
import { useRead } from './useRead'

/** On the writing page, for the site owner only: nobody else's page draws this. */
export default function AdminEntry({ authUrl }: { authUrl: string }) {
  const api = useMemo(() => createAdminApi(authUrl), [authUrl])
  const { result } = useRead(useCallback(() => api.site(), [api]))
  const words = useI18n().lang === 'en' ? enEntry : zhEntry
  // An API from before profiles were reviewed tells only of posts.
  const waiting = result?.ok ? result.data.pendingPosts + (result.data.pendingProfiles ?? 0) : 0
  return (
    // A plain link: the admin pages come with response headers of their own.
    <a className={styles.button} href="/write/admin">
      {words.admin}
      {waiting > 0 && (
        <span className={styles.badge}>{words.waitingCount.replace('{n}', String(waiting))}</span>
      )}
    </a>
  )
}
