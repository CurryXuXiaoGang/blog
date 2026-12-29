'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Pagination } from '@/features/post-listing'
import { createAdminApi, type AdminApi, type AdminResult } from '@/lib/admin-api'
import type { AdminPostPage, AdminPostSummary } from '@/lib/api-client'
import { formatDate, formatDateTime } from '@/lib/dates'
import AuthNotice, { isIdentityFailure } from './AuthNotice'
import { discardBackup, listBackups, type StoredBackup } from './backup'
import DiscardButton from './DiscardButton'
import StatusBadge from './StatusBadge'
import { useHeading } from './useHeading'
import styles from './write.module.css'

const PAGE_NUMBER = /^[1-9][0-9]*$/

type Listing = { page: number; result: AdminResult<AdminPostPage> }

/** Reads the page named in the address; one past the end becomes the last one. */
async function readList(api: AdminApi): Promise<Listing> {
  const raw = new URLSearchParams(window.location.search).get('page') ?? ''
  let page = PAGE_NUMBER.test(raw) && Number.isSafeInteger(Number(raw)) ? Number(raw) : 1
  let result = await api.list(page)
  if (result.ok && result.data.items.length === 0 && result.data.total > 0) {
    page = Math.ceil(result.data.total / result.data.pageSize)
    result = await api.list(page)
  }
  return { page, result }
}

function when({ status, savedAt, publishedAt }: AdminPostSummary): string {
  if (status === 'draft') return `上次保存 ${formatDateTime(savedAt)}`
  if (status === 'unpublished') return '读者看不到'
  return `发布于 ${formatDate(publishedAt!)}`
}

function Row({ post }: { post: AdminPostSummary }) {
  const titleId = `post-${post.id}`
  return (
    <li className={styles.row}>
      <div className={styles.rowText}>
        <p id={titleId} className={styles.rowTitle}>
          {post.title.trim() ? post.title : '无标题'}
        </p>
        <p className={styles.meta}>
          <StatusBadge status={post.status} />
          {post.status === 'published' && post.hasUnpublishedChanges && (
            <span className={`${styles.badge} ${styles.changed}`}>有未发布的修改</span>
          )}
          <span>{when(post)}</span>
        </p>
      </div>
      {/* A plain link: leaving the writing pages reloads the document (design D7). */}
      <a className={styles.button} href={`/write/edit?id=${post.id}`} aria-describedby={titleId}>
        {post.status === 'draft' ? '继续写' : '编辑'}
      </a>
    </li>
  )
}

/** Unsaved content kept in this browser, each with a way back to it. */
function BackupList({
  backups,
  onDiscard,
}: {
  backups: StoredBackup[]
  onDiscard(backup: StoredBackup): void
}) {
  return (
    <section className={`${styles.card} ${styles.backups}`} aria-labelledby="backups">
      <h2 id="backups" className={styles.subtitle}>
        这台设备上没保存的内容
      </h2>
      <ul className={styles.list}>
        {backups.map((backup) => {
          const { id, copy, data } = backup
          const titleId = `backup-${id}-${copy}`
          const isNew = data.baseVersion === null ? '&new=1' : ''
          return (
            <li key={titleId} className={styles.row}>
              <div className={styles.rowText}>
                <p id={titleId} className={styles.rowTitle}>
                  {data.title.trim() ? data.title : '无标题'}
                </p>
                <p className={styles.meta}>最后改动 {formatDateTime(data.changedAt)}</p>
              </div>
              <div className={styles.choices}>
                <a
                  className={styles.button}
                  href={`/write/edit?id=${id}${isNew}&copy=${copy}`}
                  aria-describedby={titleId}
                >
                  继续写
                </a>
                <DiscardButton
                  title={data.title}
                  describedBy={titleId}
                  onDiscard={() => onDiscard(backup)}
                >
                  丢弃
                </DiscardButton>
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** The author's posts, read by the browser. Nothing of them is in the page as served. */
export default function PostTable({ authUrl }: { authUrl: string }) {
  const api = useMemo(() => createAdminApi(authUrl), [authUrl])
  const [listing, setListing] = useState<Listing | null>(null)
  const [backups, setBackups] = useState<StoredBackup[]>([])
  const [slow, setSlow] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [headingRef, heading] = useHeading()

  useEffect(() => {
    let current = true
    // Shown only past one second (design.md §6).
    const timer = setTimeout(() => setSlow(true), 1001)
    void readList(api).then((read) => {
      if (!current) return
      clearTimeout(timer)
      setListing(read)
      // Only now is it known that the author is the one looking.
      setBackups(read.result.ok ? listBackups() : [])
    })
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [api, attempt])

  const reload = useCallback(() => {
    setListing(null)
    setSlow(false)
    setAttempt((n) => n + 1)
  }, [])

  // A page brought back by the back button still shows what it read before.
  useEffect(() => {
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) reload()
    }
    window.addEventListener('pageshow', restored)
    return () => window.removeEventListener('pageshow', restored)
  }, [reload])

  function retry() {
    heading.focus()
    reload()
  }

  const result = listing?.result
  const failure = result && !result.ok ? result.failure : null
  const data = result?.ok ? result.data : null

  function discard(backup: StoredBackup) {
    discardBackup(backup)
    // Also shows what its page has written there meanwhile, if so.
    setBackups(listBackups())
    heading.rescue()
  }

  return (
    <div className={styles.write}>
      <div className={styles.head}>
        <h1 ref={headingRef} tabIndex={-1} className={styles.title}>
          写作
        </h1>
        {result && !(failure && isIdentityFailure(failure)) && (
          <div className={styles.choices}>
            <a className={styles.button} href="/write/images">
              图片
            </a>
            <a className={styles.primary} href="/write/edit">
              写新文章
            </a>
          </div>
        )}
      </div>
      {data && backups.length > 0 && <BackupList backups={backups} onDiscard={discard} />}
      <div role="status">
        {!listing && slow && <p className={styles.text}>正在读取</p>}
        {failure && <AuthNotice failure={failure} authUrl={authUrl} onRetry={retry} />}
        {failure && !isIdentityFailure(failure) && (
          <div className={`${styles.card} ${styles.notice}`}>
            <p className={styles.text}>文章列表读不出来</p>
            <button type="button" className={styles.button} onClick={retry}>
              重试
            </button>
          </div>
        )}
        {data?.total === 0 && (
          <div className={`${styles.card} ${styles.notice}`}>
            <p className={styles.text}>还没有文章</p>
          </div>
        )}
      </div>
      {data && data.total > 0 && (
        <div className={styles.card}>
          <ul className={styles.list}>
            {data.items.map((post) => (
              <Row key={post.id} post={post} />
            ))}
          </ul>
          <Pagination
            page={listing!.page}
            pages={Math.ceil(data.total / data.pageSize)}
            base="/write"
          />
        </div>
      )}
    </div>
  )
}
