'use client'

import Link from 'next/link'
import type { AdminFailure } from '@/lib/admin-api'
import { loginUrl } from '@/lib/login'
import type { WriteKey } from './messages'
import { useWriteText } from './useWriteText'
import styles from './write.module.css'

type IdentityKind =
  'login_required' | 'mfa_required' | 'not_author' | 'still_unauthenticated' | 'auth_unavailable'

const TITLES: Record<IdentityKind, WriteKey> = {
  login_required: 'signInRequired',
  mfa_required: 'mfaRequired',
  not_author: 'notAuthor',
  still_unauthenticated: 'unconfirmed',
  auth_unavailable: 'authUnavailable',
}

export const identityKey = (kind: IdentityKind) => TITLES[kind]

/** Whether the request failed on who is asking, rather than on what was asked. */
export function isIdentityFailure(
  failure: AdminFailure,
): failure is AdminFailure & { kind: IdentityKind } {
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
  return (
    <div className={`${styles.card} ${styles.notice}`}>
      <p className={styles.noticeTitle}>{t(TITLES[kind])}</p>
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
