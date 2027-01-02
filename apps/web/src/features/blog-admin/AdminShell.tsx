'use client'

import { useCallback, useEffect, useMemo, type ReactNode } from 'react'
import { writeStyles as styles } from '@/features/post-authoring'
import { createAdminApi } from '@/lib/admin-api'
import { useDocumentTitle } from '@/lib/i18n/DocumentTitle'
import type { AdminKey } from './messages'
import own from './blog-admin.module.css'
import { useAdminText } from './useAdminText'
import { useRead } from './useRead'

type Props = {
  authUrl: string
  current?: 'pending' | 'posts' | 'authors'
  title: AdminKey
  /** Changes when what waits may have changed, so that the number is read again. */
  decided?: number
  /** Off where the page's own heading is the title of the post being read. */
  heading?: boolean
  children: ReactNode
}

/**
 * Around every admin page. The links between them are plain ones: only a whole page load brings
 * the response headers the proxy puts on these pages.
 */
export default function AdminShell(props: Props) {
  const { authUrl, current, title, decided = 0, heading = true, children } = props
  const api = useMemo(() => createAdminApi(authUrl), [authUrl])
  const site = useCallback(() => api.site(), [api])
  const { result, reload } = useRead(site)
  const t = useAdminText()
  useDocumentTitle(t(title))
  useEffect(() => {
    if (decided > 0) reload()
  }, [decided, reload])

  const here = (section: Props['current']) => (current === section ? 'page' : undefined)
  return (
    <div className={styles.write}>
      <div className={styles.head}>
        {heading ? (
          <h1 className={styles.title}>{t('admin')}</h1>
        ) : (
          <p className={styles.title}>{t('admin')}</p>
        )}
        <a className={styles.button} href="/write">
          {t('backToWriting')}
        </a>
      </div>
      <nav aria-label={t('sections')} className={`${styles.choices} ${own.sections}`}>
        <a
          className={`${styles.button} ${own.section}`}
          href="/write/admin"
          aria-current={here('pending')}
        >
          {t('pending')}
          <span role="status" className={own.count}>
            {result?.ok ? ` ${result.data.pendingPosts + (result.data.pendingProfiles ?? 0)}` : ''}
          </span>
        </a>
        <a
          className={`${styles.button} ${own.section}`}
          href="/write/admin/posts"
          aria-current={here('posts')}
        >
          {t('allPosts')}
        </a>
        <a
          className={`${styles.button} ${own.section}`}
          href="/write/admin/authors"
          aria-current={here('authors')}
        >
          {t('authors')}
        </a>
      </nav>
      {children}
    </div>
  )
}
