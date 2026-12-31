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
  /** What to say when the reader has to sign in, and when nothing more is known. */
  signInKey: ReactionKey
  otherKey: ReactionKey
  onRetry(): void
  /** The wait is over. */
  onExpire(): void
}

/** Why it did not work and what to do about it. The browser never goes to sign in by itself. */
export default function Notice(props: Props) {
  const { failure, authUrl, signInKey, otherKey, onRetry } = props
  const t = useReactionText()
  const expire = useEffectEvent(props.onExpire)
  useEffect(() => {
    if (failure.kind !== 'rate_limited') return
    const timer = setTimeout(() => expire(), failure.seconds * 1000)
    return () => clearTimeout(timer)
  }, [failure])

  if (failure.kind === 'rate_limited') {
    const [unit, n] = waitOf(failure.seconds)
    return <span>{t('tooOften', { wait: t(unit, { n }) })}</span>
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
      <span>{t(failure.kind === 'unavailable' ? 'unconfirmed' : otherKey)}</span>
      <button type="button" className={styles.button} onClick={onRetry}>
        {t('retry')}
      </button>
    </>
  )
}
