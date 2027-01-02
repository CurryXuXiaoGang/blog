'use client'

import { useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import { Notice, reactionText } from '@/features/post-reactions'
import shared from '@/features/post-reactions/reactions.module.css'
import { useAccountEntry } from '@/lib/account/AccountEntryProvider'
import { listFollows, setFollow, type FollowedAuthor } from '@/lib/api-client'
import { formatDate } from '@/lib/dates'
import { useI18n } from '@/lib/i18n/LanguageProvider'
import { callReader, type ReaderFailure, type ReaderResult } from '@/lib/reader-api'
import { myFollowsText } from './followText'
import styles from './myFollows.module.css'

/** The most the API gives at once. */
const PAGE_SIZE = 50

type Props = {
  /** An earlier read said following is on: its name may be written though this one fails. */
  on: boolean
  /** Whether following is on. Not called where the answer does not say. */
  onRead(on: boolean): void
  /** The list is about to go, and it has the focus. */
  onGone(): void
  /** Nobody is signed in (any more). The page says so, for everything on it. */
  onSignedOut(): void
}

/**
 * The people the reader follows, each to be unfollowed on its own. Nothing at all when following
 * is switched off. Names link with plain anchors: an address fetched ahead would tell the logs
 * whom the reader follows (design D20).
 */
export default function MyFollows({ on, onRead, onGone, onSignedOut }: Props) {
  const { authUrl } = useAccountEntry()
  const { lang } = useI18n()
  // `turn` goes up to read again.
  const [turn, setTurn] = useState(0)
  const [result, setResult] = useState<ReaderResult<FollowedAuthor[]> | null>(null)
  const [slow, setSlow] = useState(false)
  const [removing, setRemoving] = useState<string | null>(null)
  const [problem, setProblem] = useState<{ handle: string; failure: ReaderFailure } | null>(null)
  const [removed, setRemoved] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const section = useRef<HTMLElement>(null)
  const buttons = useRef(new Map<string, HTMLButtonElement>())
  // Set once this list is done with: what was clicked was the wish of whoever was reading it.
  const gone = useRef(false)
  const id = useId()
  const noticeId = `${id}-notice`
  const again = () => setTurn((n) => n + 1)

  const signedOut = (answer: ReaderResult<unknown>) =>
    !answer.ok && answer.failure.kind === 'login_required'
  const tell = useEffectEvent((answer: ReaderResult<unknown>) => {
    if (signedOut(answer)) onSignedOut()
    else if (answer.ok || answer.failure.kind === 'not_found') {
      // Only a retry gets here with the section shown: switched off, it goes.
      if (!answer.ok && section.current?.contains(document.activeElement)) onGone()
      onRead(answer.ok)
    }
  })

  useEffect(() => {
    gone.current = false
    // On the way into the back-forward cache, where the next reader may be someone else.
    const leave = (event: PageTransitionEvent) => {
      if (event.persisted) gone.current = true
    }
    window.addEventListener('pagehide', leave)
    return () => {
      window.removeEventListener('pagehide', leave)
      gone.current = true
    }
  }, [])

  useEffect(() => {
    let left = false
    const timer = setTimeout(() => setSlow(true), 1000)
    /** Every page; undefined once nobody is waiting for them. */
    async function readAll(): Promise<ReaderResult<FollowedAuthor[]> | undefined> {
      const items: FollowedAuthor[] = []
      for (let page = 1; ; page++) {
        const answer = await callReader(authUrl, (options) =>
          listFollows({ ...options, query: { page, page_size: PAGE_SIZE } }),
        )
        if (left) return
        if (!answer.ok) return answer
        items.push(...answer.data.items)
        if (answer.data.items.length === 0 || items.length >= answer.data.total) {
          // Pages are counted by position: a follow made in between repeats an author.
          return { ok: true, data: [...new Map(items.map((a) => [a.handle, a])).values()] }
        }
      }
    }
    void readAll().then((answer) => {
      if (!answer) return
      clearTimeout(timer)
      setSlow(false)
      setResult(answer)
      tell(answer)
    })
    return () => {
      left = true
      clearTimeout(timer)
    }
  }, [authUrl, turn])

  const list = result?.ok ? result.data : null
  // The limit counts every button together.
  const mustWait = problem?.failure.kind === 'rate_limited'

  async function unfollow(handle: string): Promise<void> {
    if (removing !== null || mustWait) return
    setRemoving(handle)
    setProblem(null)
    setRemoved(false)
    // Asked in here too: after renewing a login the request is sent a second time.
    const answer = await callReader(authUrl, async (options) =>
      gone.current ? {} : setFollow({ ...options, body: { handle, following: false } }),
    )
    if (gone.current) return
    setRemoving(null)
    if (signedOut(answer)) return onSignedOut()
    if (!answer.ok) {
      setProblem({ handle, failure: answer.failure })
      return
    }
    // Its button is about to go.
    heading.current?.focus()
    setRemoved(true)
    setResult((shown) =>
      shown?.ok ? { ok: true, data: shown.data.filter((a) => a.handle !== handle) } : shown,
    )
  }

  // Following is not named before there is an answer: it may be switched off.
  if (!result) {
    return slow ? <div role="status">{reactionText(lang, 'loading')}</div> : null
  }
  if (!result.ok && ['not_found', 'login_required'].includes(result.failure.kind)) return null
  const text = myFollowsText[lang]
  // Only a read that worked says following is on; until one does, it is not named.
  const named = on || result.ok
  return (
    <section
      ref={section}
      tabIndex={-1}
      className={`${shared.section} ${styles.follows}`}
      aria-labelledby={named ? `${id}-title` : undefined}
    >
      {named && (
        <h2 id={`${id}-title`} ref={heading} tabIndex={-1} className={shared.sectionTitle}>
          {text.title}
        </h2>
      )}
      <div className={shared.notice} role="status">
        {!result.ok && (
          <Notice
            failure={result.failure}
            authUrl={authUrl}
            other={reactionText(lang, 'readFailed')}
            onRetry={() => {
              // The retry button is about to go.
              ;(heading.current ?? section.current)?.focus()
              again()
            }}
            onExpire={again}
          />
        )}
        {removed && <span>{text.unfollowed}</span>}
      </div>
      {list?.length === 0 && <p className={styles.nobody}>{text.nobody}</p>}
      {list && list.length > 0 && (
        <ul className={shared.list}>
          {list.map((author) => {
            const nameId = `${id}-${author.handle}`
            return (
              <li key={author.handle} className={shared.item}>
                <div className={shared.itemText}>
                  <p id={nameId} className={styles.name}>
                    {author.published ? (
                      <a
                        className={`${shared.action} ${shared.titleLink}`}
                        href={`/authors/${author.handle}/`}
                      >
                        {author.name}
                      </a>
                    ) : (
                      author.name
                    )}
                  </p>
                  <p className={shared.meta}>
                    {text.since.replace('{date}', formatDate(author.followedAt))}
                  </p>
                </div>
                <button
                  type="button"
                  ref={(element) => {
                    if (element) buttons.current.set(author.handle, element)
                    else buttons.current.delete(author.handle)
                  }}
                  className={shared.button}
                  aria-disabled={removing !== null || mustWait}
                  aria-describedby={mustWait ? `${nameId} ${noticeId}` : nameId}
                  onClick={() => void unfollow(author.handle)}
                >
                  {text.unfollow}
                </button>
                <div
                  id={problem?.handle === author.handle ? noticeId : undefined}
                  className={shared.notice}
                  role="status"
                >
                  {problem?.handle === author.handle && (
                    <Notice
                      failure={problem.failure}
                      authUrl={authUrl}
                      other={reactionText(lang, 'notSaved')}
                      onRetry={() => {
                        // The retry button is about to go.
                        buttons.current.get(author.handle)?.focus()
                        void unfollow(author.handle)
                      }}
                      onExpire={() => setProblem(null)}
                    />
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
