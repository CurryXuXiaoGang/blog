'use client'

import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import { useAccountEntry } from '@/lib/account/AccountEntryProvider'
import Notice from './Notice'
import { createReactions, type Kind } from './reactions'
import styles from './reactions.module.css'
import { useReactionText } from './useReactionText'

const SHAPES: Record<Kind, string> = {
  like: 'M12 20.5 4.2 12.8a5 5 0 0 1 7.1-7.1l.7.7.7-.7a5 5 0 0 1 7.1 7.1z',
  favorite: 'M6 3.5h12v17l-6-4.5-6 4.5z',
}

/** The buttons under an article; `likes` is the number just read. */
export default function ReactionButtons({ slug, likes }: { slug: string; likes: number }) {
  const { entry, authUrl } = useAccountEntry()
  const t = useReactionText()
  const [store] = useState(() => createReactions(slug, authUrl, likes))
  const { saved, want, problem, ...shown } = useSyncExternalStore(store.subscribe, store.snapshot)
  const buttons = useRef<Partial<Record<Kind, HTMLButtonElement | null>>>({})
  const noticeId = useId()
  const mustWait = problem?.failure.kind === 'rate_limited'
  const signedIn = entry === 'signed-in'

  // Only for a reader known to be signed in (design D50). Failing is not worth a word yet: a
  // click reads it again.
  useEffect(() => {
    if (signedIn) void store.load()
  }, [signedIn, store])

  // A wish shows before it is saved, but not while it is unclear whether anyone is signed in.
  const on = (kind: Kind) => (saved || signedIn ? want[kind] : undefined) ?? saved?.[kind] ?? false
  const count = shown.likes + (saved && on('like') ? 1 : 0)

  const button = (kind: Kind, extra?: string) => (
    <button
      type="button"
      ref={(element) => {
        buttons.current[kind] = element
      }}
      className={`${styles.button} ${styles.toggle}`}
      aria-pressed={on(kind)}
      aria-disabled={mustWait}
      aria-describedby={mustWait ? noticeId : undefined}
      onClick={() => store.ask(kind, !on(kind))}
    >
      {/* Filled when pressed: the state is not told by colour alone. */}
      <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true">
        <path d={SHAPES[kind]} />
      </svg>
      <span>
        {t(kind)}
        {extra}
      </span>
    </button>
  )

  return (
    <>
      <div className={styles.buttons} role="group" aria-label={t('reactions')}>
        {button('like', ` ${count.toLocaleString('en-US')}`)}
        {button('favorite')}
        {saved && on('favorite') && (
          <a className={styles.action} href="/me">
            {t('viewFavorites')}
          </a>
        )}
      </div>
      <div id={noticeId} className={styles.notice} role="status">
        {problem && (
          <Notice
            failure={problem.failure}
            authUrl={authUrl}
            signInKey="signInToReact"
            other={t('notSaved')}
            onRetry={() => {
              // The retry button is about to go.
              buttons.current[problem.kind]?.focus()
              store.ask(problem.kind, problem.target)
            }}
            onExpire={store.dismiss}
          />
        )}
      </div>
    </>
  )
}
