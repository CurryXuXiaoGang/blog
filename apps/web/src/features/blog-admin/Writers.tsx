'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AuthNotice,
  ConfirmDialog,
  isIdentityFailure,
  writeStyles as styles,
} from '@/features/post-authoring'
import { Pagination } from '@/features/post-listing'
import { createAdminApi, type AdminFailure } from '@/lib/admin-api'
import type { SiteWriter } from '@/lib/api-client'
import { formatDate, formatDateTimeSeconds } from '@/lib/dates'
import AdminShell from './AdminShell'
import own from './blog-admin.module.css'
import { failureKey } from './failureKey'
import type { AdminKey } from './messages'
import { readPage } from './readPage'
import ReadState from './ReadState'
import { useAdminText } from './useAdminText'
import { useRead } from './useRead'
import { withAuthored } from './withAuthored'

/**
 * What is being asked about. A stop is lifted by its time; who has left has nothing else, and no
 * name.
 */
type Question =
  | { action: 'stop'; profileId: string; name: string }
  | { action: 'resume'; stoppedAt: string; name: string | null }

/** Said above the list once a dialog is gone. */
type Told = { key: AdminKey; name: string; failed?: boolean }

function Row({ writer, onAsk }: { writer: SiteWriter; onAsk(question: Question): void }) {
  const t = useAdminText()
  const { profileId, handle, stoppedAt } = writer
  // Listed by hand with no profile: nothing to name them by, and they cannot write anyway.
  const name = writer.name ?? t('unsigned')
  const nameId = `writer-${profileId ?? writer.since}`
  return (
    <li className={styles.row}>
      <div className={styles.rowText}>
        <p id={nameId} className={styles.rowTitle}>
          <bdi>{name}</bdi>
        </p>
        <p className={styles.meta}>
          <span className={`${styles.badge} ${stoppedAt ? styles.changed : styles.live}`}>
            {t(stoppedAt ? 'isStopped' : 'writing')}
          </span>
          {handle && <span>{handle}</span>}
          <span>{t('startedOn', { date: formatDate(writer.since) })}</span>
          <span>{t('publicPosts', { n: writer.posts })}</span>
          {stoppedAt && <span>{t('stoppedAt', { time: formatDateTimeSeconds(stoppedAt) })}</span>}
        </p>
      </div>
      <div className={styles.choices}>
        {stoppedAt ? (
          <button
            type="button"
            className={styles.button}
            aria-describedby={nameId}
            onClick={() => onAsk({ action: 'resume', stoppedAt, name })}
          >
            {t('resume')}
          </button>
        ) : (
          profileId && (
            <button
              type="button"
              className={styles.button}
              aria-describedby={nameId}
              onClick={() => onAsk({ action: 'stop', profileId, name })}
            >
              {t('stop')}
            </button>
          )
        )}
      </div>
    </li>
  )
}

/** Who has started writing, and stopping one of them or letting them back. */
export default function Writers({ authUrl }: { authUrl: string }) {
  const api = useMemo(() => createAdminApi(authUrl), [authUrl])
  const read = useCallback(() => readPage((page) => api.writers(page)), [api])
  const { result, slow, reload, retry } = useRead(read)
  const [question, setQuestion] = useState<Question | null>(null)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<AdminFailure | null>(null)
  const [told, setTold] = useState<Told | null>(null)
  const status = useRef<HTMLParagraphElement>(null)
  /** Set at once, before the buttons are disabled: a second click sends nothing. */
  const sending = useRef(false)
  const t = useAdminText()
  const data = result?.ok ? result.data : null

  // The button that was used may be gone, with its row or for another.
  useEffect(() => status.current?.focus(), [told])

  function ask(next: Question) {
    setFailure(null)
    setTold(null)
    setQuestion(next)
  }

  async function decide(asked: Question) {
    if (sending.current) return
    sending.current = true
    setBusy(true)
    const stopping = asked.action === 'stop'
    const answer = stopping
      ? await api.stopWriter(asked.profileId)
      : await api.resumeWriter(asked.stoppedAt)
    sending.current = false
    setBusy(false)
    setQuestion(null)
    const name = asked.name ?? ''
    if (answer.ok) {
      const done = stopping ? 'writerStopped' : asked.name ? 'writerResumed' : 'departedResumed'
      setTold({ key: done, name })
      return reload()
    }
    // It has changed since the list was read: read again, to show how things are now.
    if (answer.failure.kind === 'not_found') {
      setTold({ key: stopping ? 'writerGone' : 'alreadyResumed', name, failed: true })
      return reload()
    }
    if (isIdentityFailure(answer.failure)) return setFailure(answer.failure)
    const otherwise = stopping ? 'stopFailed' : 'resumeFailed'
    // `reviewBusy` speaks of a post; here it only says that it was not done.
    const key =
      answer.failure.kind === 'review_busy' ? otherwise : failureKey(answer.failure, otherwise)
    setTold({ key, name, failed: true })
  }

  const identity = failure && isIdentityFailure(failure) ? failure : null

  return (
    <AdminShell authUrl={authUrl} current="authors" title="authors">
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
          {withAuthored(t, told.key, { name: told.name })}
        </p>
      )}
      {identity && (
        <AuthNotice failure={identity} authUrl={authUrl} onRetry={() => setFailure(null)} />
      )}
      {data && (
        <p className={`${styles.text} ${own.total}`}>
          {t('writerCount', { count: data.total, limit: data.limit })}
        </p>
      )}
      {data?.total === 0 && (
        <div className={`${styles.card} ${styles.notice}`}>
          <p className={styles.text}>{t('noWriters')}</p>
        </div>
      )}
      {data && data.total > 0 && (
        <div className={styles.card}>
          <ul className={styles.list} aria-label={t('authors')}>
            {data.items.map((writer) => (
              <Row key={writer.profileId ?? writer.since} writer={writer} onAsk={ask} />
            ))}
          </ul>
          <Pagination
            page={data.page}
            pages={Math.ceil(data.total / data.pageSize)}
            base="/write/admin/authors"
          />
        </div>
      )}
      {data && data.left.length > 0 && (
        <>
          <h2 id="departed" className={own.departed}>
            {t('departed')}
          </h2>
          <div className={styles.card}>
            <ul className={styles.list} aria-labelledby="departed">
              {data.left.map(({ stoppedAt }) => (
                <li key={stoppedAt} className={styles.row}>
                  <p
                    id={`stop-${stoppedAt}`}
                    className={`${styles.rowText} ${styles.meta} ${own.departedTime}`}
                  >
                    {t('stoppedAt', { time: formatDateTimeSeconds(stoppedAt) })}
                  </p>
                  <div className={styles.choices}>
                    <button
                      type="button"
                      className={styles.button}
                      aria-describedby={`stop-${stoppedAt}`}
                      onClick={() => ask({ action: 'resume', stoppedAt, name: null })}
                    >
                      {t('resume')}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
      {question && (
        <ConfirmDialog
          open
          title={t(question.action === 'stop' ? 'stopTitle' : 'resumeTitle')}
          lines={
            question.action === 'stop'
              ? [
                  t('stopNow', { name: question.name }),
                  t('stopCannot'),
                  t('stopKeeps'),
                  t('stopSubmitted'),
                ]
              : [question.name ? t('resumeNow', { name: question.name }) : t('resumeDeparted')]
          }
          authored={question.name ?? undefined}
          confirm={t(question.action === 'stop' ? 'stop' : 'resume')}
          cancel={t('cancel')}
          busy={busy}
          onConfirm={() => void decide(question)}
          onCancel={() => setQuestion(null)}
        />
      )}
    </AdminShell>
  )
}
