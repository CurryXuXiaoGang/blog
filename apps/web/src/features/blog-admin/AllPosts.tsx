'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  AuthNotice,
  ConfirmDialog,
  isIdentityFailure,
  writeStyles as styles,
} from '@/features/post-authoring'
import { Pagination } from '@/features/post-listing'
import { createAdminApi, type AdminFailure } from '@/lib/admin-api'
import type { SitePost } from '@/lib/api-client'
import { formatDate } from '@/lib/dates'
import { htmlLang } from '@/lib/i18n/lang'
import AdminShell from './AdminShell'
import { failureKey, reasonProblem } from './failureKey'
import type { AdminKey } from './messages'
import { readPage } from './readPage'
import ReadState from './ReadState'
import ReasonDialog from './ReasonDialog'
import { useAdminText, type AdminTranslate } from './useAdminText'
import { useRead } from './useRead'
import { withAuthored } from './withAuthored'

type Action = 'takeDown' | 'restore'

/** What is being asked about. */
type Question = { action: Action; post: SitePost }

/** Said above the list once a dialog is gone. */
type Told = { key: AdminKey; title: string; failed?: boolean }

function Row({ post, onAsk }: { post: SitePost; onAsk(action: Action): void }) {
  const t = useAdminText()
  const titleId = `post-${post.id}`
  const published = post.status === 'published'
  const name =
    post.author === 'anonymous' ? (
      t('formerAuthor')
    ) : post.penName ? (
      <bdi>{post.penName}</bdi>
    ) : (
      t('unsigned')
    )
  return (
    <li className={styles.row}>
      <div className={styles.rowText}>
        <p id={titleId} className={styles.rowTitle}>
          <bdi>{post.title}</bdi>
        </p>
        <p className={styles.meta}>
          <span className={`${styles.badge} ${published ? styles.live : styles.changed}`}>
            {t(published ? 'isPublished' : 'isUnpublished')}
          </span>
          <span>{name}</span>
          <span>{t('firstPublished', { date: formatDate(post.publishedAt) })}</span>
        </p>
      </div>
      <div className={styles.choices}>
        {post.publicUrl && (
          <a className={styles.button} href={post.publicUrl} aria-describedby={titleId}>
            {t('view')}
          </a>
        )}
        {published && (
          <button
            type="button"
            className={styles.button}
            aria-describedby={titleId}
            onClick={() => onAsk('takeDown')}
          >
            {t('takeDown')}
          </button>
        )}
        {!published && post.author === 'anonymous' && (
          <button
            type="button"
            className={styles.button}
            aria-describedby={titleId}
            onClick={() => onAsk('restore')}
          >
            {t('restore')}
          </button>
        )}
      </div>
    </li>
  )
}

/** What taking this post down does, which depends on whose it is. */
function consequences({ title, author }: SitePost, t: AdminTranslate): ReactNode[] {
  // The list does not tell a post's language; it counts as Chinese, as elsewhere.
  const now = withAuthored(t, 'takeDownNow', { title }, {}, htmlLang('zh'))
  if (author === 'owner') return [now, t('takeDownOwner')]
  if (author === 'anonymous') return [now, t('takeDownAnonymous')]
  return [now, t('takeDownWriter'), t('takeDownPending')]
}

/** Every post that has been public, whoever wrote it. No draft is among them. */
export default function AllPosts({ authUrl }: { authUrl: string }) {
  const api = useMemo(() => createAdminApi(authUrl), [authUrl])
  const read = useCallback(() => readPage((page) => api.sitePosts(page)), [api])
  const { result, slow, reload, retry } = useRead(read)
  const [question, setQuestion] = useState<Question | null>(null)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<AdminFailure | null>(null)
  const [told, setTold] = useState<Told | null>(null)
  /** How many decisions changed something, for the number of what waits. */
  const [changed, setChanged] = useState(0)
  const status = useRef<HTMLParagraphElement>(null)
  /** Set at once, before the buttons are disabled: a second click sends nothing. */
  const sending = useRef(false)
  const t = useAdminText()
  const data = result?.ok ? result.data : null

  // The button that was used is usually gone with its row.
  useEffect(() => status.current?.focus(), [told])

  function ask(action: Action, post: SitePost) {
    setFailure(null)
    setTold(null)
    setQuestion({ action, post })
  }

  function close() {
    setQuestion(null)
    setFailure(null)
  }

  /** The dialog goes, and the list is read again, to show how things are now. */
  function settle(next: Told) {
    close()
    setTold(next)
    setChanged((n) => n + 1)
    reload()
  }

  async function decide({ action, post }: Question, reason?: string) {
    if (sending.current) return
    sending.current = true
    setBusy(true)
    setFailure(null)
    const answer =
      action === 'takeDown' ? await api.takeDown(post.id, reason) : await api.restore(post.id)
    sending.current = false
    setBusy(false)
    const { title } = post
    if (answer.ok) return settle({ key: action === 'takeDown' ? 'takenDown' : 'restored', title })
    const { kind } = answer.failure
    if (kind === 'not_published') return settle({ key: 'alreadyDown', title, failed: true })
    if (kind === 'not_found') return settle({ key: 'postGone', title, failed: true })
    if (kind === 'not_restorable') return settle({ key: 'notRestorable', title, failed: true })
    setFailure(answer.failure)
    // With a reason typed, the dialog stays and keeps it.
    if (action === 'restore') {
      setQuestion(null)
      setTold(null)
    }
  }

  const identity = failure && isIdentityFailure(failure)
  const rejected = failure && reasonProblem(failure)
  const why = failure && !rejected && !identity ? t(failureKey(failure, 'takeDownFailed')) : null
  // Beside what is being asked: the page behind cannot be reached from there. Signing in opens
  // a new tab, so what was typed stays.
  const signIn = identity ? (
    <AuthNotice failure={failure} authUrl={authUrl} onRetry={() => setFailure(null)} newTab />
  ) : null

  return (
    <AdminShell authUrl={authUrl} current="posts" title="allPosts" decided={changed}>
      <ReadState
        failure={result && !result.ok ? result.failure : null}
        loading={!result && slow}
        authUrl={authUrl}
        onRetry={retry}
      />
      {told && (
        <p
          ref={status}
          tabIndex={-1}
          role={told.failed ? 'alert' : 'status'}
          className={styles.text}
        >
          {withAuthored(t, told.key, { title: told.title })}
        </p>
      )}
      {identity && !question && (
        <AuthNotice failure={failure} authUrl={authUrl} onRetry={() => setFailure(null)} />
      )}
      {failure && !identity && !question && (
        <p role="alert" className={`${styles.text} ${styles.failure}`}>
          {t(failureKey(failure, 'restoreFailed'))}
        </p>
      )}
      {data?.total === 0 && (
        <div className={`${styles.card} ${styles.notice}`}>
          <p className={styles.text}>{t('noPosts')}</p>
        </div>
      )}
      {data && data.total > 0 && (
        <div className={styles.card}>
          <ul className={styles.list} aria-label={t('allPosts')}>
            {data.items.map((post) => (
              <Row key={post.id} post={post} onAsk={(action) => ask(action, post)} />
            ))}
          </ul>
          <Pagination
            page={data.page}
            pages={Math.ceil(data.total / data.pageSize)}
            base="/write/admin/posts"
          />
        </div>
      )}
      {question?.action === 'takeDown' && question.post.author === 'writer' && (
        <ReasonDialog
          title={t('takeDownTitle')}
          lines={consequences(question.post, t)}
          confirm={t('takeDown')}
          tone="plain"
          busy={busy}
          failed={signIn ?? (why && <p className={`${styles.text} ${styles.failure}`}>{why}</p>)}
          rejected={rejected}
          onConfirm={(reason) => void decide(question, reason)}
          onCancel={close}
        />
      )}
      {question && !(question.action === 'takeDown' && question.post.author === 'writer') && (
        <ConfirmDialog
          open
          title={t(question.action === 'takeDown' ? 'takeDownTitle' : 'restoreTitle')}
          lines={
            question.action === 'takeDown'
              ? consequences(question.post, t)
              : [t('restoreNow', { title: question.post.title })]
          }
          authored={question.post.title}
          confirm={t(question.action === 'takeDown' ? 'takeDown' : 'restore')}
          cancel={t('cancel')}
          busy={busy}
          onConfirm={() => void decide(question)}
          onCancel={close}
        >
          {signIn}
          {why && question.action === 'takeDown' && (
            <p role="alert" className={`${styles.text} ${styles.failure}`}>
              {why}
            </p>
          )}
        </ConfirmDialog>
      )}
    </AdminShell>
  )
}
