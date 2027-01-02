'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AuthNotice,
  ConfirmDialog,
  isIdentityFailure,
  writeStyles as styles,
} from '@/features/post-authoring'
import { Pagination } from '@/features/post-listing'
import { createAdminApi, type AdminFailure, type AdminResult } from '@/lib/admin-api'
import type { SiteWriter, SiteWriterPage } from '@/lib/api-client'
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
  | { action: 'resume'; stoppedAt: string; name: null }
  | { action: 'resume'; stoppedAt: string; name: string; row: string }

/** Said above the list once a dialog is gone. */
type Told = { key: AdminKey; name: string; failed?: boolean }

/** One still on the list; one who has left has only `stoppedAt`. */
type Listed = SiteWriter & { since: string; posts: number }

const isListed = (writer: SiteWriter): writer is Listed => writer.since !== null
const rowKey = (writer: Listed) => writer.profileId ?? writer.since

/** No answer, or the server's own failure: it may have been carried out. */
const isUnclear = ({ kind }: AdminFailure) =>
  kind === 'network' || kind === 'timeout' || kind === 'server'

/** Whether a row stopped at `time` would come after `first`, the first row of a page. */
const startsBefore = (first: SiteWriter | undefined, time: string) =>
  !!first && (isListed(first) || first.stoppedAt! < time)

/**
 * Whether the list, read again, shows what was asked for. One who has left is known to be gone only
 * if what was read covers where their row would be: rows move between pages, so the page before is
 * read too when theirs could be on it.
 */
async function carriedOut(
  asked: Question,
  data: SiteWriterPage,
  list: (page: number) => Promise<AdminResult<SiteWriterPage>>,
): Promise<boolean> {
  if (asked.action === 'stop') {
    return data.items.some((each) => each.profileId === asked.profileId && each.stoppedAt !== null)
  }
  if (asked.name !== null) {
    return data.items.some(
      (each) => isListed(each) && rowKey(each) === asked.row && each.stoppedAt === null,
    )
  }
  let { items } = data
  let fromStart = data.page === 1 || startsBefore(items[0], asked.stoppedAt)
  if (!fromStart) {
    const previous = await list(data.page - 1)
    if (!previous.ok) return false
    fromStart = data.page === 2 || startsBefore(previous.data.items[0], asked.stoppedAt)
    items = [...previous.data.items, ...items]
  }
  const last = items.at(-1)
  const toEnd =
    data.page * data.pageSize >= data.total ||
    (!!last && !isListed(last) && last.stoppedAt! > asked.stoppedAt)
  return fromStart && toEnd && !items.some((each) => each.stoppedAt === asked.stoppedAt)
}

function Row({ writer, onAsk }: { writer: Listed; onAsk(question: Question): void }) {
  const t = useAdminText()
  const { profileId, handle, stoppedAt } = writer
  // Listed by hand with no profile: nothing to name them by, and they cannot write anyway.
  const name = writer.name ?? t('unsigned')
  const nameId = `writer-${rowKey(writer)}`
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
            onClick={() => onAsk({ action: 'resume', stoppedAt, name, row: rowKey(writer) })}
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
  const listed = data?.items.filter(isListed) ?? []
  const departed = data?.items.filter((each) => !isListed(each)) ?? []
  const pagination = data && (
    <Pagination
      page={data.page}
      pages={Math.ceil(data.total / data.pageSize)}
      base="/write/admin/authors"
    />
  )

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
    // Read again before saying anything; a list that cannot be read stays as it was.
    const fresh =
      !answer.ok && isUnclear(answer.failure) ? await readPage((page) => api.writers(page)) : null
    const done = fresh?.ok && (await carriedOut(asked, fresh.data, api.writers))
    sending.current = false
    setBusy(false)
    setQuestion(null)
    const name = asked.name ?? ''
    if (answer.ok || done) {
      const key = stopping ? 'writerStopped' : asked.name ? 'writerResumed' : 'departedResumed'
      setTold({ key, name })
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
    if (fresh?.ok) reload()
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
          {t('writerCount', { count: data.listed, limit: data.limit })}
        </p>
      )}
      {data?.listed === 0 && (
        <div className={`${styles.card} ${styles.notice}`}>
          <p className={styles.text}>{t('noWriters')}</p>
        </div>
      )}
      {listed.length > 0 && (
        <div className={styles.card}>
          <ul className={styles.list} aria-label={t('authors')}>
            {listed.map((writer) => (
              <Row key={rowKey(writer)} writer={writer} onAsk={ask} />
            ))}
          </ul>
          {departed.length === 0 && pagination}
        </div>
      )}
      {departed.length > 0 && (
        <>
          <h2 id="departed" className={own.departed}>
            {t('departed')}
          </h2>
          <div className={styles.card}>
            <ul className={styles.list} aria-labelledby="departed">
              {departed.map(({ stoppedAt }) => (
                <li key={stoppedAt} className={styles.row}>
                  <p
                    id={`stop-${stoppedAt}`}
                    className={`${styles.rowText} ${styles.meta} ${own.departedTime}`}
                  >
                    {t('stoppedAt', { time: formatDateTimeSeconds(stoppedAt!) })}
                  </p>
                  <div className={styles.choices}>
                    <button
                      type="button"
                      className={styles.button}
                      aria-describedby={`stop-${stoppedAt}`}
                      onClick={() => ask({ action: 'resume', stoppedAt: stoppedAt!, name: null })}
                    >
                      {t('resume')}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
            {pagination}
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
