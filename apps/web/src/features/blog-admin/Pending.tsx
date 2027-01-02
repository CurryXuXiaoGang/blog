'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { writeStyles as styles } from '@/features/post-authoring'
import { Pagination } from '@/features/post-listing'
import { createAdminApi } from '@/lib/admin-api'
import type { PendingReview } from '@/lib/api-client'
import { formatDateTime } from '@/lib/dates'
import AdminShell from './AdminShell'
import ProfileRow, { type Outcome } from './ProfileRow'
import { readPending } from './readPending'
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
  const read = useCallback(() => readPending(api), [api])
  const { result, slow, reload, retry } = useRead(read)
  /** How many decisions were made here, and what is said of the last one. */
  const [decided, setDecided] = useState<{ count: number; said: Outcome }>({ count: 0, said: null })
  const said = useRef<HTMLParagraphElement>(null)
  const t = useAdminText()
  const data = result?.ok ? result.data : null

  // The row that was decided on goes: the focus goes to what is said of it.
  useEffect(() => said.current?.focus(), [decided])

  function onDecided(outcome: Outcome) {
    setDecided((last) => ({ count: last.count + 1, said: outcome }))
    reload()
  }

  return (
    <AdminShell authUrl={authUrl} current="pending" title="pending" decided={decided.count}>
      {decided.said && (
        <div className={`${styles.card} ${styles.notice}`}>
          <p key={decided.count} ref={said} tabIndex={-1} data-said className={styles.text}>
            {t(decided.said)}
          </p>
        </div>
      )}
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
            {data.items.map((item) =>
              item.kind === 'post' ? (
                <Row key={item.post.submissionId} post={item.post} />
              ) : (
                // Keyed by what is shown too: a newer one starts over, dialog and all.
                <ProfileRow
                  key={`${item.profile.profileId} ${item.profile.seen}`}
                  profile={item.profile}
                  read={data}
                  api={api}
                  authUrl={authUrl}
                  onDecided={onDecided}
                />
              ),
            )}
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
