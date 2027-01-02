'use client'

import { useEffect, useEffectEvent, useId, useRef, useState, useSyncExternalStore } from 'react'
import { Notice, reactionText, useRestored } from '@/features/post-reactions'
import { readText } from '@/features/post-reactions/readMessages'
import { useAccountEntry } from '@/lib/account/AccountEntryProvider'
import { useI18n } from '@/lib/i18n/LanguageProvider'
import styles from './follow.module.css'
import { followStore, forget } from './followStore'
import { followText } from './followText'

type Props = {
  handle: string
  /** The keyboard was on the button this one takes the place of. */
  takeFocus: boolean
}

/**
 * Back to the button only for a keyboard that is on one, on its notice, or nowhere: not away from
 * whatever else the reader has moved on to.
 */
function focusButton(handle: string): void {
  const focused = document.activeElement
  const boxes = [...document.querySelectorAll(`[data-follow="${CSS.escape(handle)}"]`)]
  const own = boxes.find((box) => box.contains(focused))
  if (!own && focused !== document.body) return
  for (const box of own ? [own] : boxes) {
    box.querySelector<HTMLButtonElement>('button[aria-pressed]')?.focus()
    // A copy hidden by the style sheet does not take it: on to the next.
    if (document.activeElement !== document.body) return
  }
}

/** The button with its logic: a chunk of its own, which FollowLoader fetches. */
export default function FollowControl({ handle, takeFocus }: Props) {
  const { entry, authUrl } = useAccountEntry()
  const { lang } = useI18n()
  const [store, setStore] = useState(() => followStore(handle, authUrl))
  const { saved, want, unread, problem } = useSyncExternalStore(store.subscribe, store.snapshot)
  // Clicked while signed out: nothing is sent, the reader is only told to sign in.
  const [prompted, setPrompted] = useState(false)
  // The notice of a limit, put away. It stays in the page: it counts the time.
  const [closed, setClosed] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const noticeId = useId()
  const signedIn = entry === 'signed-in'

  useEffect(() => {
    if (signedIn) void store.load()
  }, [signedIn, store])
  useEffect(() => {
    if (takeFocus) button.current?.focus()
  }, [takeFocus])
  useRestored(() => {
    forget(handle, store)
    setStore(followStore(handle, authUrl))
    setPrompted(false)
    setClosed(false)
  })

  const mustWait = problem?.failure.kind === 'rate_limited'
  const failure =
    prompted && entry === 'signed-out' ? ({ kind: 'login_required' } as const) : problem?.failure
  const shown = !saved?.self && failure !== undefined && !(mustWait && closed)

  const close = () => {
    // First, and for any copy: dismissing re-renders before the next copy's listener runs, and
    // takes that listener away.
    focusButton(handle)
    if (mustWait) {
      setClosed(true)
    } else {
      setPrompted(false)
      store.dismiss()
    }
  }
  const escaped = useEffectEvent(close)
  useEffect(() => {
    if (!shown) return
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') escaped()
    }
    document.addEventListener('keydown', escape)
    return () => document.removeEventListener('keydown', escape)
  }, [shown])

  if (saved?.self) {
    return <span className={styles.self}>{followText[lang].self}</span>
  }

  const ready = entry === 'signed-out' || (signedIn && (saved !== null || unread))
  const pressed = (saved || signedIn ? want : undefined) ?? saved?.following ?? false

  return (
    <>
      <button
        type="button"
        ref={button}
        className={styles.button}
        aria-pressed={pressed}
        aria-disabled={!ready || mustWait}
        aria-describedby={mustWait ? noticeId : undefined}
        data-limited={mustWait || undefined}
        onClick={() => {
          if (mustWait) return setClosed(false)
          if (!ready) return
          if (entry === 'signed-out') setPrompted(true)
          else store.ask(!pressed)
        }}
      >
        {followText[lang][pressed ? 'following' : 'follow']}
      </button>
      <div className={styles.notice} role="status" data-closed={(mustWait && closed) || undefined}>
        {failure && (
          // Apart from the close button, whose word is no part of the button's description.
          <div id={noticeId} className={styles.message}>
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
              onExpire={() => {
                setClosed(false)
                store.dismiss()
              }}
            />
          </div>
        )}
        {failure && (
          <button
            type="button"
            className={styles.retry}
            onClick={() => {
              // Not every browser moves the focus to a clicked button.
              button.current?.focus()
              close()
            }}
          >
            {readText[lang].close}
          </button>
        )}
      </div>
    </>
  )
}
