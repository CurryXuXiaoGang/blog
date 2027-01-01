'use client'

import Link from 'next/link'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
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

/** What the last press of the download button came to. */
type Download = 'started' | 'noImages' | { wait: number } | { failure: AdminFailure }

function DownloadSection({ api, authUrl }: { api: AdminApi; authUrl: string }) {
  const t = useWriteText()
  const [outcome, setOutcome] = useState<Download | null>(null)
  const [asking, setAsking] = useState(false)

  // Asked first: a refused download would leave the page for the bare answer of the API, and
  // the asking renews an expired login, which opening the address cannot.
  async function download() {
    if (asking) return
    setAsking(true)
    setOutcome(null)
    const result = await api.myData()
    setAsking(false)
    if (!result.ok) return setOutcome({ failure: result.failure })
    const { retryAfterSeconds, imagesAvailable } = result.data
    if (retryAfterSeconds > 0) return setOutcome({ wait: retryAfterSeconds })
    if (!imagesAvailable) return setOutcome('noImages')
    // A file to save, not a page of the site: the router has nothing to do with it.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign(EXPORT_URL)
    setOutcome('started')
  }

  const retry = (
    <button type="button" className={styles.button} onClick={() => void download()}>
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
          {retry}
        </>
      )
    }
    if ('wait' in outcome) {
      const hours = outcome.wait >= 3600
      const n = Math.ceil(outcome.wait / (hours ? 3600 : 60))
      return (
        <p className={styles.text}>{t(hours ? 'downloadInHours' : 'downloadInMinutes', { n })}</p>
      )
    }
    const { failure } = outcome
    if (isIdentityFailure(failure)) {
      return <AuthNotice failure={failure} authUrl={authUrl} onRetry={() => void download()} />
    }
    return (
      <>
        <p className={styles.text}>{t('downloadFailed')}</p>
        {retry}
      </>
    )
  }

  return (
    <section className={`${styles.card} ${styles.notice}`} aria-labelledby="download">
      <h2 id="download" className={styles.noticeTitle}>
        {t('downloadTitle')}
      </h2>
      <p className={styles.text}>{t('downloadIncludes')}</p>
      <p className={styles.hint}>{t('downloadLimit')}</p>
      <button
        type="button"
        className={styles.primary}
        aria-disabled={asking}
        onClick={() => void download()}
      >
        {t('downloadZip')}
      </button>
      <div role="status" className={styles.fields}>
        {said()}
      </div>
    </section>
  )
}

function LeaveSection({
  api,
  authUrl,
  onLeft,
}: {
  api: AdminApi
  authUrl: string
  onLeft(): void
}) {
  const t = useWriteText()
  const [keep, setKeep] = useState(false)
  const [agreed, setAgreed] = useState(false)
  const [sending, setSending] = useState(false)
  const [failure, setFailure] = useState<AdminFailure | null>(null)

  async function leave() {
    setSending(true)
    setFailure(null)
    const result = await api.leave(keep)
    setSending(false)
    if (!result.ok) return setFailure(result.failure)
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

  return (
    <section className={`${styles.card} ${styles.notice}`} aria-labelledby="leave">
      <h2 id="leave" className={styles.noticeTitle}>
        {t('leaveTitle')}
      </h2>
      <p className={styles.text}>{t('leaveIntro')}</p>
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
              <p className={styles.text}>{t('leaveFailed')}</p>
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
            type="submit"
            className={`${styles.button} ${styles.danger}`}
            disabled={!agreed || sending}
            aria-describedby={agreed ? undefined : 'leave-why'}
          >
            {t(sending ? 'leaving' : 'leaveAction')}
          </button>
        </div>
      </form>
    </section>
  )
}

/** Taking one's content away, and for an invited author leaving with or without it. */
export default function DataPanel({ authUrl }: { authUrl: string }) {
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
          <DownloadSection api={api} authUrl={authUrl} />
          {!data.isOwner && <LeaveSection api={api} authUrl={authUrl} onLeft={done} />}
        </div>
      )}
    </div>
  )
}
