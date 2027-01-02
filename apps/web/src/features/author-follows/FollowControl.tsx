'use client'

import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import { Notice, reactionText, useRestored } from '@/features/post-reactions'
import { useAccountEntry } from '@/lib/account/AccountEntryProvider'
import { useI18n } from '@/lib/i18n/LanguageProvider'
import styles from './follow.module.css'
import { followStore, forget } from './followStore'
import { followText } from './followText'

/** The button with its logic: a chunk of its own, which FollowButton fetches. */
export default function FollowControl({ handle }: { handle: string }) {
  const { entry, authUrl } = useAccountEntry()
  const { lang } = useI18n()
  const [store, setStore] = useState(() => followStore(handle, authUrl))
  const { saved, want, unread, problem } = useSyncExternalStore(store.subscribe, store.snapshot)
  // Clicked while signed out: nothing is sent, the reader is only told to sign in.
  const [prompted, setPrompted] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const noticeId = useId()
  const signedIn = entry === 'signed-in'

  useEffect(() => {
    if (signedIn) void store.load()
  }, [signedIn, store])
  useRestored(() => {
    forget(handle, store)
    setStore(followStore(handle, authUrl))
    setPrompted(false)
  })

  if (saved?.self) {
    return <span className={styles.self}>{followText[lang].self}</span>
  }

  const mustWait = problem?.failure.kind === 'rate_limited'
  const ready = entry === 'signed-out' || (signedIn && (saved !== null || unread))
  const pressed = (saved || signedIn ? want : undefined) ?? saved?.following ?? false
  const failure =
    prompted && entry === 'signed-out' ? ({ kind: 'login_required' } as const) : problem?.failure

  return (
    <>
      <button
        type="button"
        ref={button}
        className={styles.button}
        aria-pressed={pressed}
        aria-disabled={!ready || mustWait}
        aria-describedby={mustWait ? noticeId : undefined}
        onClick={() => {
          if (!ready) return
          if (entry === 'signed-out') setPrompted(true)
          else store.ask(!pressed)
        }}
      >
        {followText[lang][pressed ? 'following' : 'follow']}
      </button>
      <div id={noticeId} className={styles.notice} role="status">
        {failure && (
          <Notice
            failure={failure}
            authUrl={authUrl}
            signInKey="signInToFollow"
            other={reactionText(lang, 'notSaved')}
            onRetry={() => {
              // The retry button is about to go.
              button.current?.focus()
              // A notice with a retry button is one of the store's.
              store.ask(problem!.target)
            }}
            onExpire={store.dismiss}
          />
        )}
      </div>
    </>
  )
}
