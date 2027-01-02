'use client'

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Pagination } from '@/features/post-listing'
import { createAdminApi, type AdminApi, type AdminResult } from '@/lib/admin-api'
import type { AdminPostPage, AdminPostSummary } from '@/lib/api-client'
import { formatDate, formatDateTime } from '@/lib/dates'
import { htmlLang, type Lang } from '@/lib/i18n/lang'
import AuthNotice, { isIdentityFailure } from './AuthNotice'
import { applyScope, discardBackup, listBackups, type StoredBackup } from './backup'
import DiscardButton from './DiscardButton'
import { IsOwner } from './isOwner'
import QuotaCard from './QuotaCard'
import StatusBadge from './StatusBadge'
import { useHeading } from './useHeading'
import { useWriteText, type Translate } from './useWriteText'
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

function when({ status, savedAt, publishedAt }: AdminPostSummary, t: Translate): string {
  if (status === 'draft') return t('lastSaved', { time: formatDateTime(savedAt) })
  if (status === 'unpublished') return t('hidden')
  return t('publishedOn', { date: formatDate(publishedAt!) })
}

/** Where the post stands with the site owner; of a public one, its changes do. */
function ReviewBadge({ status, review }: AdminPostSummary) {
  const t = useWriteText()
  if (!review) return null
  const waits = review.state === 'pending'
  const said =
    status === 'published'
      ? t(waits ? 'changesPending' : 'changesReturned')
      : t(waits ? 'reviewPending' : 'reviewReturned')
  return <span className={`${styles.badge} ${waits ? '' : styles.changed}`}>{said}</span>
}

/** A post's title in the author's words, or the interface's word for having none. */
function RowTitle({ id, title, language }: { id: string; title: string; language?: Lang }) {
  const t = useWriteText()
  const written = title.trim() !== ''
  return (
    <p id={id} className={styles.rowTitle} lang={written ? htmlLang(language ?? 'zh') : undefined}>
      {written ? title : t('untitled')}
    </p>
  )
}

function Row({ post }: { post: AdminPostSummary }) {
  const t = useWriteText()
  // It can only be looked at while it waits for the site owner.
  const waits = post.review?.state === 'pending'
  const titleId = `post-${post.id}`
  return (
    <li className={styles.row}>
      <div className={styles.rowText}>
        <RowTitle id={titleId} title={post.title} language={post.language} />
        <p className={styles.meta}>
          {/* A post never public is a draft, unless the site owner has it or returned it. */}
          {!(post.status === 'draft' && post.review) && <StatusBadge status={post.status} />}
          <ReviewBadge {...post} />
          {post.status === 'published' && post.hasUnpublishedChanges && !post.review && (
            <span className={`${styles.badge} ${styles.changed}`}>{t('hasChanges')}</span>
          )}
          <span>{when(post, t)}</span>
        </p>
        {/* As typed, and in no language that anybody has named. */}
        {post.review?.reason && <p className={styles.reason}>{post.review.reason}</p>}
      </div>
      {/* A plain link: leaving the writing pages reloads the document (design D7). */}
      <a className={styles.button} href={`/write/edit?id=${post.id}`} aria-describedby={titleId}>
        {t(waits ? 'view' : post.status === 'draft' ? 'keepWriting' : 'edit')}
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
  const t = useWriteText()
  return (
    <section className={`${styles.card} ${styles.backups}`} aria-labelledby="backups">
      <h2 id="backups" className={styles.subtitle}>
        {t('unsavedHere')}
      </h2>
      <ul className={styles.list}>
        {backups.map((backup) => {
          const { id, copy, data } = backup
          const titleId = `backup-${id}-${copy}`
          const isNew = data.baseVersion === null ? '&new=1' : ''
          return (
            <li key={titleId} className={styles.row}>
              <div className={styles.rowText}>
                <RowTitle id={titleId} title={data.title} language={data.language} />
                <p className={styles.meta}>
                  {t('lastChanged', { time: formatDateTime(data.changedAt) })}
                </p>
              </div>
              <div className={styles.choices}>
                <a
                  className={styles.button}
                  href={`/write/edit?id=${id}${isNew}&copy=${copy}`}
                  aria-describedby={titleId}
                >
                  {t('keepWriting')}
                </a>
                <DiscardButton
                  title={data.title}
                  language={data.language}
                  describedBy={titleId}
                  onDiscard={() => onDiscard(backup)}
                >
                  {t('discard')}
                </DiscardButton>
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

type ListProps = {
  authUrl: string
  /** The way into the admin pages, drawn only once the account is known to be the owner's. */
  ownerEntry: ReactNode
  invited: boolean
  setInvited(invited: boolean): void
}

/** The author's posts, read by the browser. Nothing of them is in the page as served. */
export default function PostTable(props: { authUrl: string; ownerEntry?: ReactNode }) {
  const { authUrl, ownerEntry } = props
  // Only when the account is known not to be the site owner's (design D15).
  const [invited, setInvited] = useState(false)
  // Around all of the page: what is worded outside of it gets the owner's words.
  return (
    <IsOwner value={!invited}>
      <PostList
        authUrl={authUrl}
        ownerEntry={ownerEntry}
        invited={invited}
        setInvited={setInvited}
      />
    </IsOwner>
  )
}

function PostList({ authUrl, ownerEntry, invited, setInvited }: ListProps) {
  const api = useMemo(() => createAdminApi(authUrl), [authUrl])
  const [listing, setListing] = useState<Listing | null>(null)
  const [backups, setBackups] = useState<StoredBackup[]>([])
  const [slow, setSlow] = useState(false)
  /** Whether there is a profile to edit: not while author profiles are off. */
  const [hasProfile, setHasProfile] = useState(false)
  /** Null until the account is known, which the entry to exporting waits for. */
  const [isOwner, setIsOwner] = useState<boolean | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [headingRef, heading] = useHeading()
  const t = useWriteText()

  useEffect(() => {
    let current = true
    // Shown only past one second (design.md §6).
    const timer = setTimeout(() => setSlow(true), 1001)
    const me = api.me()
    void me.then((account) => {
      if (current) setInvited(account.ok && account.data.isOwner === false)
    })
    void readList(api).then(async (read) => {
      if (!current) return
      clearTimeout(timer)
      setListing(read)
      // Only once the list was let through: whoever it refused would be refused again.
      if (read.result.ok) {
        void api.profile().then((profile) => {
          if (current) setHasProfile(profile.ok)
        })
      }
      // Backups need the account as well; the list does not wait for it.
      const account = await me
      if (!current) return
      applyScope(account)
      if (account.ok) setIsOwner(account.data.isOwner)
      // Only now is it known that the author is the one looking.
      setBackups(read.result.ok ? listBackups() : [])
    })
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [api, attempt, setInvited])

  const reload = useCallback(() => {
    setListing(null)
    setHasProfile(false)
    setIsOwner(null)
    setBackups([])
    setInvited(false)
    setSlow(false)
    setAttempt((n) => n + 1)
  }, [setInvited])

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
          {t('write')}
        </h1>
        {result && !(failure && isIdentityFailure(failure)) && (
          <div className={styles.choices}>
            {isOwner && ownerEntry}
            {hasProfile && (
              <a className={styles.button} href="/write/profile">
                {t('myPage')}
              </a>
            )}
            <a className={styles.button} href="/write/images">
              {t('images')}
            </a>
            {isOwner !== null && (
              <a className={styles.button} href="/write/data">
                {t(isOwner ? 'exportEntry' : 'exportOrLeaveEntry')}
              </a>
            )}
            <a className={styles.primary} href="/write/edit">
              {t('newPost')}
            </a>
          </div>
        )}
      </div>
      {data && backups.length > 0 && <BackupList backups={backups} onDiscard={discard} />}
      {invited && <QuotaCard api={api} />}
      <div role="status">
        {!listing && slow && <p className={styles.text}>{t('loading')}</p>}
        {failure && <AuthNotice failure={failure} authUrl={authUrl} onRetry={retry} />}
        {failure && !isIdentityFailure(failure) && (
          <div className={`${styles.card} ${styles.notice}`}>
            <p className={styles.text}>{t('listFailed')}</p>
            <button type="button" className={styles.button} onClick={retry}>
              {t('retry')}
            </button>
          </div>
        )}
        {data?.total === 0 && (
          <div className={`${styles.card} ${styles.notice}`}>
            <p className={styles.text}>{t('noPosts')}</p>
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
