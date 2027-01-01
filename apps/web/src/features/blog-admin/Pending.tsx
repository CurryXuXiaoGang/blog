'use client'

import { useCallback, useMemo } from 'react'
import { writeStyles as styles } from '@/features/post-authoring'
import { Pagination } from '@/features/post-listing'
import { createAdminApi } from '@/lib/admin-api'
import type { PendingReview } from '@/lib/api-client'
import { formatDateTime } from '@/lib/dates'
import AdminShell from './AdminShell'
import { readPage } from './readPage'
import ReadState from './ReadState'
import { useAdminText } from './useAdminText'
import { useRead } from './useRead'

function Row({ post }: { post: PendingReview }) {
  const t = useAdminText()
  const titleId = `review-${post.submissionId}`
  return (
    <li className={styles.row}>
      <div className={styles.rowText}>
        {/* The writer's words, as text; their language is not told in this list. */}
        <p id={titleId} className={styles.rowTitle}>
          <bdi>{post.title}</bdi>
        </p>
        <p className={styles.meta}>
          <span className={`${styles.badge} ${post.isUpdate ? styles.changed : ''}`}>
            {t(post.isUpdate ? 'update' : 'newPost')}
          </span>
          <span>{post.penName ? <bdi>{post.penName}</bdi> : t('unsigned')}</span>
          <span>{t('submittedAt', { time: formatDateTime(post.submittedAt) })}</span>
        </p>
      </div>
      <a
        className={styles.button}
        href={`/write/admin/review?id=${post.submissionId}`}
        aria-describedby={titleId}
      >
        {t('review')}
      </a>
    </li>
  )
}

/** What waits for the site owner, the longest waiting first. */
export default function Pending({ authUrl }: { authUrl: string }) {
  const api = useMemo(() => createAdminApi(authUrl), [authUrl])
  const read = useCallback(() => readPage((page) => api.reviews(page)), [api])
  const { result, slow, retry } = useRead(read)
  const t = useAdminText()
  const data = result?.ok ? result.data : null

  return (
    <AdminShell authUrl={authUrl} current="pending" title="pending">
      <ReadState
        failure={result && !result.ok ? result.failure : null}
        loading={!result && slow}
        authUrl={authUrl}
        onRetry={retry}
      />
      {data?.total === 0 && (
        <div className={`${styles.card} ${styles.notice}`}>
          <p className={styles.text}>{t('nothingPending')}</p>
        </div>
      )}
      {data && data.total > 0 && (
        <div className={styles.card}>
          <ul className={styles.list} aria-label={t('pending')}>
            {data.items.map((post) => (
              <Row key={post.submissionId} post={post} />
            ))}
          </ul>
          <Pagination
            page={data.page}
            pages={Math.ceil(data.total / data.pageSize)}
            base="/write/admin"
          />
        </div>
      )}
    </AdminShell>
  )
}
