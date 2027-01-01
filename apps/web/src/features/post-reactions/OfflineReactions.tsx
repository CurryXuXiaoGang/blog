'use client'

import { useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import { useAccountEntry } from '@/lib/account/AccountEntryProvider'
import {
  listMyOfflineReactions,
  removeOfflineFavorite,
  removeOfflineLike,
  type OfflineReaction,
} from '@/lib/api-client'
import { formatDate } from '@/lib/dates'
import { callReader, type ReaderFailure, type ReaderResult } from '@/lib/reader-api'
import Notice from './Notice'
import styles from './reactions.module.css'
import { useReactionText } from './useReactionText'

/** The most the API gives at once. */
const PAGE_SIZE = 50

/** The API says nothing of the post: a record is named by its kind and time. */
const keyOf = (item: OfflineReaction) => `${item.kind} ${item.reactedAt}`

type Props = {
  /** Nobody is signed in (any more). The page says so, for everything on it. */
  onSignedOut(): void
}

/**
 * The reader's likes and favorites on posts that are no longer published, which cannot be undone
 * anywhere else. Nothing at all when there are none.
 */
export default function OfflineReactions({ onSignedOut }: Props) {
  const { authUrl } = useAccountEntry()
  const t = useReactionText()
  // `turn` goes up to read again.
  const [turn, setTurn] = useState(0)
  const [result, setResult] = useState<ReaderResult<OfflineReaction[]> | null>(null)
  const [slow, setSlow] = useState(false)
  const [removing, setRemoving] = useState<string | null>(null)
  const [problem, setProblem] = useState<{ key: string; failure: ReaderFailure } | null>(null)
  const [removed, setRemoved] = useState<OfflineReaction['kind'] | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const buttons = useRef(new Map<string, HTMLButtonElement>())
  const id = useId()
  const noticeId = `${id}-notice`
  const again = () => setTurn((n) => n + 1)

  const signedOut = (answer: ReaderResult<unknown>) =>
    !answer.ok && answer.failure.kind === 'login_required'
  const tell = useEffectEvent((answer: ReaderResult<unknown>) => {
    if (signedOut(answer)) onSignedOut()
  })

  useEffect(() => {
    let left = false
    const timer = setTimeout(() => setSlow(true), 1000)
    /** Every page; undefined once nobody is waiting for them. */
    async function readAll(): Promise<ReaderResult<OfflineReaction[]> | undefined> {
      const items: OfflineReaction[] = []
      for (let page = 1; ; page++) {
        const answer = await callReader(authUrl, (options) =>
          listMyOfflineReactions({ ...options, query: { page, page_size: PAGE_SIZE } }),
        )
        if (left) return
        if (!answer.ok) return answer
        items.push(...answer.data.items)
        if (answer.data.items.length === 0 || items.length >= answer.data.total) {
          // Pages are counted by position: a post going offline in between repeats a record.
          return { ok: true, data: [...new Map(items.map((item) => [keyOf(item), item])).values()] }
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

  async function remove(item: OfflineReaction): Promise<void> {
    const key = keyOf(item)
    if (removing !== null || mustWait) return
    setRemoving(key)
    setProblem(null)
    setRemoved(null)
    const call = item.kind === 'like' ? removeOfflineLike : removeOfflineFavorite
    const answer = await callReader(authUrl, (options) =>
      call({ ...options, query: { reacted_at: item.reactedAt } }),
    )
    setRemoving(null)
    if (signedOut(answer)) return onSignedOut()
    if (!answer.ok) {
      setProblem({ key, failure: answer.failure })
      return
    }
    // Its button is about to go.
    heading.current?.focus()
    setRemoved(item.kind)
    setResult((shown) =>
      shown?.ok ? { ok: true, data: shown.data.filter((other) => keyOf(other) !== key) } : shown,
    )
  }

  if (!result && !slow) return null
  if (result && !result.ok && ['not_found', 'login_required'].includes(result.failure.kind)) {
    return null
  }
  // Once something was removed here, the word about it stays although nothing else does.
  if (list?.length === 0 && !removed) return null
  return (
    <section className={styles.section} aria-labelledby="my-offline-reactions">
      <h2 id="my-offline-reactions" ref={heading} tabIndex={-1} className={styles.sectionTitle}>
        {t('offline')}
      </h2>
      <div className={styles.notice} role="status">
        {!result && t('loading')}
        {result && !result.ok && (
          <Notice
            failure={result.failure}
            authUrl={authUrl}
            other={t('readFailed')}
            onRetry={() => {
              heading.current?.focus()
              again()
            }}
            onExpire={again}
          />
        )}
        {removed && <span>{t(removed === 'like' ? 'unliked' : 'unfavoritedOffline')}</span>}
      </div>
      {list && list.length > 0 && (
        <ul className={styles.list}>
          {list.map((item) => {
            const key = keyOf(item)
            const textId = `${id}-${item.kind}-${item.reactedAt}`
            const date = formatDate(item.reactedAt)
            return (
              <li key={key} className={styles.item}>
                <div id={textId} className={styles.itemText}>
                  <p className={styles.offlinePost}>{t('offlinePost')}</p>
                  <p className={styles.meta}>
                    {t(item.kind === 'like' ? 'likedOn' : 'favoritedOn', { date })}
                  </p>
                </div>
                <button
                  type="button"
                  ref={(element) => {
                    if (element) buttons.current.set(key, element)
                    else buttons.current.delete(key)
                  }}
                  className={styles.button}
                  aria-disabled={removing !== null || mustWait}
                  aria-describedby={mustWait ? `${textId} ${noticeId}` : textId}
                  onClick={() => void remove(item)}
                >
                  {t(item.kind === 'like' ? 'unlike' : 'unfavorite')}
                </button>
                <div
                  id={problem?.key === key ? noticeId : undefined}
                  className={styles.notice}
                  role="status"
                >
                  {problem?.key === key && (
                    <Notice
                      failure={problem.failure}
                      authUrl={authUrl}
                      other={t('notSaved')}
                      onRetry={() => {
                        // The retry button is about to go.
                        buttons.current.get(key)?.focus()
                        void remove(item)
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
