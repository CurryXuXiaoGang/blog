'use client'

import { useEffect, useEffectEvent } from 'react'
import { loginUrl } from '@/lib/login'
import type { ReaderFailure } from '@/lib/reader-api'
import type { ReactionKey } from './messages'
import styles from './reactions.module.css'
import { useReactionText } from './useReactionText'

/** Rounded up, so that waiting that long is enough. */
function waitOf(seconds: number): [ReactionKey, number] {
  if (seconds <= 60) return ['seconds', seconds]
  if (seconds <= 3600) return ['minutes', Math.ceil(seconds / 60)]
  return ['hours', Math.ceil(seconds / 3600)]
}

type Props = {
  failure: ReaderFailure
  authUrl: string
  /** What to say when the reader has to sign in. */
  signInKey?: ReactionKey
  /** What to say when nothing more is known. */
  other?: string
  /** What to say while there is a limit to wait for, if not that these are too many actions. */
  tooOften?(wait: string): string
  onRetry?(): void
  /** The wait is over. */
  onExpire?(): void
}

/** Why it did not work and what to do about it. The browser never goes to sign in by itself. */
export default function Notice(props: Props) {
  const { failure, authUrl, signInKey = 'signInRequired', other, onRetry } = props
  const t = useReactionText()
  const expire = useEffectEvent(() => props.onExpire?.())
  useEffect(() => {
    if (failure.kind !== 'rate_limited') return
    const timer = setTimeout(() => expire(), failure.seconds * 1000)
    return () => clearTimeout(timer)
  }, [failure])

  if (failure.kind === 'rate_limited') {
    const [unit, n] = waitOf(failure.seconds)
    const wait = t(unit, { n })
    return <span>{props.tooOften?.(wait) ?? t('tooOften', { wait })}</span>
  }
  if (failure.kind === 'login_required') {
    return (
      <>
        <span>{t(signInKey)}</span>
        {/* Rendered only after a request failed, so there is always a window to read. */}
        <a className={styles.action} href={loginUrl(authUrl, window.location.href)}>
          {t('signIn')}
        </a>
      </>
    )
  }
  return (
    <>
      <span>{failure.kind === 'unavailable' ? t('unconfirmed') : other}</span>
      <button type="button" className={styles.button} onClick={onRetry}>
        {t('retry')}
      </button>
    </>
  )
}
