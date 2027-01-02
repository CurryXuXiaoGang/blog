'use client'

import Link from 'next/link'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import {
  AuthNotice,
  isIdentityFailure,
  useHeading,
  useWriteText,
  writeStyles as styles,
} from '@/features/post-authoring'
import { createAdminApi, type AdminApi, type AdminFailure } from '@/lib/admin-api'
import type { MyData } from '@/lib/api-client'

const EXPORT_URL = '/api/v1/admin/my-data/export'

/** What the last asking came to; a failed one remembers whether a download was to follow. */
type Download =
  | 'started'
  | 'noImages'
  | 'busy'
  | 'failed'
  | { wait: number; spent: boolean }
  | { failure: AdminFailure; thenDownload: boolean }

type QueryValue = string | string[] | undefined

/**
 * What the API said when it sent a refused download back here. Anybody can write an address, so
 * only known codes are read from it, and none of its text is shown. A used-up limit is left to
 * what the page asks: the address stays, and would still say so hours later.
 */
function refusedDownload(refused: QueryValue): Download | null {
  if (refused === undefined) return null
  if (refused === 'export_limit' || refused === 'export_spent') return null
  return refused === 'export_busy' ? 'busy' : 'failed'
}

function DownloadSection({
  api,
  authUrl,
  isOwner,
  wait,
  spent,
  refused,
}: {
  api: AdminApi
  authUrl: string
  /** The site owner's export holds nothing about reviews. */
  isOwner: boolean
  /** Seconds until an export is allowed again, as the page was told when it opened. */
  wait: number
  /** Whether that is because the export now open has had all its requests. */
  spent: boolean
  /** Why the page was sent back to, if a download was refused. */
  refused: Download | null
}) {
  const t = useWriteText()
  const [outcome, setOutcome] = useState<Download | null>(wait > 0 ? { wait, spent } : refused)
  const [asking, setAsking] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const waiting = typeof outcome === 'object' && outcome !== null && 'wait' in outcome

  // Asked first: a refused download would leave the page for the bare answer of the API, and
  // the asking renews an expired login, which opening the address cannot.
  async function ask(thenDownload: boolean) {
    if (asking) return
    // What was pressed may be about to go; this button stays.
    button.current?.focus()
    setAsking(true)
    setOutcome(null)
    const result = await api.myData()
    setAsking(false)
    if (!result.ok) return setOutcome({ failure: result.failure, thenDownload })
    const { retryAfterSeconds, imagesAvailable, downloadSpent } = result.data
    if (retryAfterSeconds > 0) {
      return setOutcome({ wait: retryAfterSeconds, spent: downloadSpent })
    }
    if (!thenDownload) return
    if (!imagesAvailable) return setOutcome('noImages')
    // A file to save, not a page of the site: the router has nothing to do with it.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign(EXPORT_URL)
    setOutcome('started')
  }

  const retry = (thenDownload: boolean) => (
    <button type="button" className={styles.button} onClick={() => void ask(thenDownload)}>
      {t('retry')}
    </button>
  )

  function said() {
    if (outcome === null) return null
    if (outcome === 'started') return <p className={styles.text}>{t('downloadStarted')}</p>
    if (outcome === 'noImages') {
      return (
        <>
          <p className={styles.text}>{t('downloadNoImages')}</p>
          {retry(true)}
        </>
      )
    }
    if (outcome === 'busy') return <p className={styles.text}>{t('downloadBusy')}</p>
    if (outcome === 'failed') {
      return (
        <>
          <p className={styles.text}>{t('downloadFailed')}</p>
          {retry(true)}
        </>
      )
    }
    if ('wait' in outcome) {
      const hours = outcome.wait >= 3600
      const n = Math.ceil(outcome.wait / (hours ? 3600 : 60))
      return (
        <>
          <div id="download-wait">
            <p className={styles.text}>{t(outcome.spent ? 'downloadSpent' : 'downloadUsedUp')}</p>
            <p className={styles.text}>
              {t(hours ? 'downloadInHours' : 'downloadInMinutes', { n })}
            </p>
          </div>
          <button type="button" className={styles.button} onClick={() => void ask(false)}>
            {t('checkAgain')}
          </button>
        </>
      )
    }
    const { failure, thenDownload } = outcome
    if (isIdentityFailure(failure)) {
      const again = () => void ask(thenDownload)
      return <AuthNotice failure={failure} authUrl={authUrl} onRetry={again} />
    }
    return (
      <>
        <p className={styles.text}>{t('downloadFailed')}</p>
        {retry(thenDownload)}
      </>
    )
  }

  return (
    <section className={`${styles.card} ${styles.notice}`} aria-labelledby="download">
      <h2 id="download" className={styles.noticeTitle}>
        {t('downloadTitle')}
      </h2>
      <p className={styles.text}>{t('downloadIncludes')}</p>
      {!isOwner && <p className={styles.text}>{t('downloadReviews')}</p>}
      <p className={styles.hint}>{t('downloadLimit')}</p>
      <button
        ref={button}
        type="button"
        className={styles.primary}
        aria-disabled={asking || waiting}
        aria-describedby={waiting ? 'download-wait' : undefined}
        onClick={() => {
          if (!waiting) void ask(true)
        }}
      >
        {t('downloadZip')}
      </button>
      <div role="status" className={styles.fields}>
        {said()}
      </div>
    </section>
  )
}

/** What asking about an account that has left answers, by how it left and what is switched on. */
const NO_LONGER_A_WRITER = new Set<AdminFailure['kind']>([
  'not_started',
  'writing_stopped',
  'mfa_required',
  'not_author',
])

function LeaveSection({
  api,
  authUrl,
  stopped,
  openWriting,
  following,
  onLeft,
}: {
  api: AdminApi
  authUrl: string
  /** Whether the site owner has stopped this account, which leaving does not undo. */
  stopped: boolean
  /** Whether writing can be started now. */
  openWriting: boolean
  /** Whether following authors is switched on. */
  following: boolean
  onLeft(): void
}) {
  const t = useWriteText()
  const [keep, setKeep] = useState(false)
  const [agreed, setAgreed] = useState(false)
  const [sending, setSending] = useState(false)
  const [failure, setFailure] = useState<AdminFailure | null>(null)

  const button = useRef<HTMLButtonElement>(null)
  /** An attempt ended without a definite answer: it may have gone through. */
  const unsure = useRef(false)

  /** Null once the account has stopped writing. */
  async function sendLeave(): Promise<AdminFailure | null> {
    const result = await api.leave(keep)
    if (result.ok) return null
    const { kind } = result.failure
    // The answer may be all that was lost, or an error came after the commit: an account that
    // is no longer an author has left.
    if (kind === 'network' || kind === 'server') {
      unsure.current = true
      const now = await api.myData()
      if (!now.ok && NO_LONGER_A_WRITER.has(now.failure.kind)) return null
    }
    // An earlier attempt is under way, and may have gone through by the next one.
    if (kind === 'leave_busy') unsure.current = true
    if (unsure.current && NO_LONGER_A_WRITER.has(kind)) return null
    return result.failure
  }

  async function leave() {
    // 「重试」 is about to go, and so are the controls that are disabled while sending.
    button.current?.focus()
    setSending(true)
    setFailure(null)
    const refused = await sendLeave()
    setSending(false)
    if (refused) return setFailure(refused)
    // The backups in this browser are the author's own: nothing here touches them.
    onLeft()
  }

  // A failure was of what was confirmed then: once that changes, no 「重试」 may stand for it.
  function change(set: (value: boolean) => void, value: boolean) {
    setFailure(null)
    set(value)
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (agreed && !sending) void leave()
  }

  const choice = (value: boolean) => {
    const id = value ? 'leave-keep' : 'leave-delete'
    return (
      <div>
        <label className={styles.languageChoice}>
          <input
            type="radio"
            name="leave"
            checked={keep === value}
            onChange={() => change(setKeep, value)}
            aria-describedby={`${id}-hint`}
          />
          {t(value ? 'leaveKeep' : 'leaveDelete')}
        </label>
        <p id={`${id}-hint`} className={styles.hint}>
          {t(value ? 'leaveKeepHint' : 'leaveDeleteHint')}
        </p>
      </div>
    )
  }

  // a stop says more than the switch: it holds whether writing is open or not
  const [beforePage, afterPage] = t(following ? 'leaveReadingFollows' : 'leaveReading').split(
    '{page}',
  )
  const intro = stopped ? 'leaveIntroStopped' : openWriting ? 'leaveIntro' : 'leaveIntroClosed'

  return (
    <section className={`${styles.card} ${styles.notice}`} aria-labelledby="leave">
      <h2 id="leave" className={styles.noticeTitle}>
        {t('leaveTitle')}
      </h2>
      <p className={styles.text}>{t(intro)}</p>
      <p className={styles.text}>
        {beforePage}
        <a className={styles.inSentence} href="/me">
          {t('readerPage')}
        </a>
        {afterPage}
      </p>
      <form className={styles.fields} onSubmit={submit}>
        <fieldset className={`${styles.language} ${styles.fields}`} disabled={sending}>
          <legend className={styles.label}>{t('leaveWhat')}</legend>
          {choice(false)}
          {choice(true)}
        </fieldset>
        <label className={styles.languageChoice}>
          <input
            type="checkbox"
            checked={agreed}
            disabled={sending}
            onChange={(event) => change(setAgreed, event.target.checked)}
          />
          {t('leaveAgree')}
        </label>
        {failure &&
          (isIdentityFailure(failure) ? (
            <div role="alert">
              <AuthNotice failure={failure} authUrl={authUrl} onRetry={() => void leave()} />
            </div>
          ) : (
            <div role="alert" className={`${styles.failure} ${styles.result}`}>
              <p className={styles.text}>
                {failure.kind === 'too_fast'
                  ? t('tooFast', { n: Math.max(1, failure.seconds) })
                  : t(failure.kind === 'leave_busy' ? 'leaveBusy' : 'leaveFailed')}
              </p>
              <button type="button" className={styles.button} onClick={() => void leave()}>
                {t('retry')}
              </button>
            </div>
          ))}
        {!agreed && (
          <p id="leave-why" className={styles.hint}>
            {t('leaveNeedsAgree')}
          </p>
        )}
        <div>
          <button
            ref={button}
            type="submit"
            className={`${styles.button} ${styles.danger}`}
            disabled={!agreed}
            aria-disabled={sending}
            aria-describedby={agreed ? undefined : 'leave-why'}
          >
            {t(sending ? 'leaving' : 'leaveAction')}
          </button>
        </div>
      </form>
    </section>
  )
}

/** Taking one's content away, and for a writer who is not the site owner leaving with or without it. */
export default function DataPanel({
  authUrl,
  refused,
  following = false,
}: {
  authUrl: string
  /** Whether following authors is switched on; the page could not tell counts as off. */
  following?: boolean
  /** The address's `refused`, as the API writes it for a refused download. */
  refused?: QueryValue
}) {
  const api = useMemo(() => createAdminApi(authUrl), [authUrl])
  const [data, setData] = useState<MyData | null>(null)
  const [unread, setUnread] = useState<AdminFailure | null>(null)
  const [left, setLeft] = useState(false)
  const [slow, setSlow] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [headingRef, heading] = useHeading()
  const t = useWriteText()

  useEffect(() => {
    let current = true
    // Shown only past one second (design.md §6).
    const timer = setTimeout(() => setSlow(true), 1001)
    void api.myData().then((result) => {
      if (!current) return
      clearTimeout(timer)
      if (result.ok) setData(result.data)
      else setUnread(result.failure)
    })
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [api, attempt])

  function reload() {
    heading.focus()
    setData(null)
    setUnread(null)
    setSlow(false)
    setAttempt((n) => n + 1)
  }

  function done() {
    heading.focus()
    setLeft(true)
  }

  return (
    <div className={styles.write}>
      <div className={styles.head}>
        <h1 ref={headingRef} tabIndex={-1} className={styles.title}>
          {t(data && !data.isOwner ? 'exportOrLeaveEntry' : 'exportEntry')}
        </h1>
        {!left && (
          <a className={styles.button} href="/write">
            {t('backToList')}
          </a>
        )}
      </div>
      <div role="status">
        {!data && !unread && slow && <p className={styles.text}>{t('loading')}</p>}
        {unread && <AuthNotice failure={unread} authUrl={authUrl} onRetry={reload} />}
        {unread && !isIdentityFailure(unread) && (
          <div className={`${styles.card} ${styles.notice}`}>
            <p className={styles.text}>{t('dataFailed')}</p>
            <button type="button" className={styles.button} onClick={reload}>
              {t('retry')}
            </button>
          </div>
        )}
        {left && (
          <div className={`${styles.card} ${styles.notice}`}>
            <h2 className={styles.noticeTitle}>{t('left')}</h2>
            <Link className={styles.textLink} href="/">
              {t('backHome')}
            </Link>
          </div>
        )}
      </div>
      {data && !left && (
        <div className={styles.fields}>
          <DownloadSection
            api={api}
            authUrl={authUrl}
            isOwner={data.isOwner}
            wait={data.retryAfterSeconds}
            spent={data.downloadSpent}
            refused={refusedDownload(refused)}
          />
          {!data.isOwner &&
            // an API from before these two fields says nothing of a stop or of the switch
            (data.stoppedAt !== undefined && typeof data.openWriting === 'boolean' ? (
              <LeaveSection
                api={api}
                authUrl={authUrl}
                stopped={data.stoppedAt !== null}
                openWriting={data.openWriting}
                following={following}
                onLeft={done}
              />
            ) : (
              <div className={`${styles.card} ${styles.notice}`}>
                <p className={styles.text}>{t('dataFailed')}</p>
                <button type="button" className={styles.button} onClick={reload}>
                  {t('retry')}
                </button>
              </div>
            ))}
        </div>
      )}
    </div>
  )
}
