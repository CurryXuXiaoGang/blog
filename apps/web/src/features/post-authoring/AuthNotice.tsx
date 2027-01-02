'use client'

import Link from 'next/link'
import type { AdminFailure } from '@/lib/admin-api'
import { formatDateTime } from '@/lib/dates'
import { loginUrl } from '@/lib/login'
import type { Problem, WriteKey } from './messages'
import { useWriteText } from './useWriteText'
import styles from './write.module.css'

type IdentityKind =
  | 'login_required'
  | 'mfa_required'
  | 'not_author'
  | 'still_unauthenticated'
  | 'auth_unavailable'
  | 'not_started'
  | 'writing_stopped'
  | 'writing_paused'

type IdentityFailure = AdminFailure & { kind: IdentityKind }

const TITLES: Record<IdentityKind, WriteKey> = {
  login_required: 'signInRequired',
  mfa_required: 'mfaRequired',
  not_author: 'notAuthor',
  still_unauthenticated: 'unconfirmed',
  auth_unavailable: 'authUnavailable',
  not_started: 'notStarted',
  writing_stopped: 'writingStopped',
  writing_paused: 'writingPaused',
}

/** To the second, which is how the owner finds the stop; in Asia/Shanghai like every date here. */
function stoppedTime(seconds: number): string {
  const iso = new Date(seconds * 1000).toISOString()
  // Time zones differ by whole minutes, so the seconds are the same in each.
  return `${formatDateTime(iso)}:${iso.slice(17, 19)}`
}

export function identityProblem(failure: IdentityFailure): Problem {
  const key = TITLES[failure.kind]
  if (failure.kind !== 'writing_stopped') return { key }
  return { key, values: { time: stoppedTime(failure.stoppedAt) } }
}

/** Whether the request failed on who is asking, rather than on what was asked. */
export function isIdentityFailure(failure: AdminFailure): failure is IdentityFailure {
  return Object.hasOwn(TITLES, failure.kind)
}

type Props = {
  failure: AdminFailure
  authUrl: string
  onRetry(): void
  /** The page holds something that leaving would lose: log in beside it. */
  newTab?: boolean
}

/** Why the author cannot go on, and what to do about it. The browser never goes there by itself. */
export default function AuthNotice({ failure, authUrl, onRetry, newTab }: Props) {
  const t = useWriteText()
  if (!isIdentityFailure(failure)) return null
  const { kind } = failure
  const tab = newTab ? { target: '_blank', rel: 'noopener' } : {}
  const { key, values } = identityProblem(failure)
  const leave =
    kind === 'writing_paused' || (failure.kind === 'writing_stopped' && failure.canLeave)
  return (
    <div className={`${styles.card} ${styles.notice}`}>
      <p className={styles.noticeTitle}>{t(key, values)}</p>
      {kind === 'not_started' && (
        // Why not Link: fetching the page ahead would tell the access log who has not started.
        <a className={styles.textLink} href="/write/start" {...tab}>
          {t('startWritingLink')}
        </a>
      )}
      {kind === 'writing_stopped' && <p className={styles.text}>{t('writingStoppedAppeal')}</p>}
      {kind === 'writing_paused' && <p className={styles.text}>{t('writingPausedPublic')}</p>}
      {leave && (
        <a className={styles.textLink} href="/write/data" {...tab}>
          {t('exportOrLeaveEntry')}
        </a>
      )}
      {kind === 'login_required' && (
        // Rendered only after a request failed, so there is always a window to read.
        <a className={styles.textLink} href={loginUrl(authUrl, window.location.href)} {...tab}>
          {t('signIn')}
        </a>
      )}
      {kind === 'mfa_required' && (
        <>
          <p className={styles.text}>{t('mfaExplained')}</p>
          <a
            className={styles.textLink}
            href={loginUrl(authUrl, window.location.href, true)}
            {...tab}
          >
            {t('mfaSignIn')}
          </a>
        </>
      )}
      {kind === 'not_author' && (
        <Link className={styles.textLink} href="/">
          {t('backHome')}
        </Link>
      )}
      {(kind === 'still_unauthenticated' || kind === 'auth_unavailable') && (
        <button type="button" className={styles.button} onClick={onRetry}>
          {t('retry')}
        </button>
      )}
    </div>
  )
}
