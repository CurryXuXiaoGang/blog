'use client'

import Link from 'next/link'
import { useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import { Pagination } from '@/features/post-listing'
import { useAccountEntry } from '@/lib/account/AccountEntryProvider'
import { listMyFavorites, setReaction, type Favorite, type FavoritePage } from '@/lib/api-client'
import { formatDate } from '@/lib/dates'
import { htmlLang } from '@/lib/i18n/lang'
import { callReader, type ReaderFailure, type ReaderResult } from '@/lib/reader-api'
import Notice from './Notice'
import styles from './reactions.module.css'
import { useReactionText } from './useReactionText'

const PAGE_SIZE = 10

type Props = {
  page: number
  /** They were asked for, and there was an answer: false when they are switched off. */
  onRead(on: boolean): void
  /** Nobody is signed in (any more). The page says so, for everything on it. */
  onSignedOut(): void
  /** A favorite turned out to be on a post that is no longer published. */
  onWentOffline(): void
}

/** The reader's own favorites. Nothing at all when they are switched off. */
export default function Favorites(props: Props) {
  const { page: asked, onRead, onSignedOut, onWentOffline } = props
  const { authUrl } = useAccountEntry()
  const t = useReactionText()
  // `turn` goes up to read the same page again.
  const [{ page, turn }, setWanted] = useState({ page: asked, turn: 0 })
  const [result, setResult] = useState<ReaderResult<FavoritePage> | null>(null)
  const [slow, setSlow] = useState(false)
  const [removing, setRemoving] = useState<string | null>(null)
  const [problem, setProblem] = useState<{ slug: string; failure: ReaderFailure } | null>(null)
  const [removed, setRemoved] = useState<Favorite | null>(null)
  // The last one asked to be removed had gone offline instead.
  const [wentOffline, setWentOffline] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const buttons = useRef(new Map<string, HTMLButtonElement>())
  const noticeId = useId()
  const again = () => setWanted((wanted) => ({ ...wanted, turn: wanted.turn + 1 }))

  const signedOut = (answer: ReaderResult<unknown>) =>
    !answer.ok && answer.failure.kind === 'login_required'
  const tell = useEffectEvent((answer: ReaderResult<unknown>) => {
    if (signedOut(answer)) onSignedOut()
    else onRead(answer.ok || answer.failure.kind !== 'not_found')
  })

  useEffect(() => {
    let left = false
    const timer = setTimeout(() => setSlow(true), 1000)
    void callReader(authUrl, (options) =>
      listMyFavorites({ ...options, query: { page, page_size: PAGE_SIZE } }),
    ).then((answer) => {
      if (left) return
      clearTimeout(timer)
      if (answer.ok && answer.data.items.length === 0) {
        const last = Math.ceil(answer.data.total / PAGE_SIZE)
        // The page's last favorite was removed, or the address names a page past the end.
        if (last > 0 && last < page) {
          window.history.replaceState(null, '', last === 1 ? '/me' : `/me?page=${last}`)
          setWanted((wanted) => ({ ...wanted, page: last }))
          return
        }
      }
      setSlow(false)
      setResult(answer)
      tell(answer)
    })
    return () => {
      left = true
      clearTimeout(timer)
    }
  }, [authUrl, page, turn])

  const list = result?.ok ? result.data : null
  // The limit counts every button together. Only while the notice is there to end the wait: its
  // favorite may have gone from the list.
  const mustWait =
    problem?.failure.kind === 'rate_limited' &&
    !!list?.items.some((item) => item.slug === problem.slug)

  async function remove(favorite: Favorite): Promise<void> {
    const { slug } = favorite
    if (removing !== null || mustWait) return
    setRemoving(slug)
    setProblem(null)
    setRemoved(null)
    setWentOffline(false)
    const answer = await callReader(authUrl, (options) =>
      setReaction({ ...options, body: { slug, kind: 'favorite', on: false } }),
    )
    setRemoving(null)
    if (signedOut(answer)) return onSignedOut()
    // Not found: the post is no longer published. The list leaves it out, and nothing was removed.
    if (!answer.ok && answer.failure.kind !== 'not_found') {
      setProblem({ slug, failure: answer.failure })
      return
    }
    // Its button is about to go.
    heading.current?.focus()
    if (answer.ok) setRemoved(favorite)
    else {
      setWentOffline(true)
      onWentOffline()
    }
    setResult((shown) =>
      shown?.ok
        ? {
            ok: true,
            data: {
              ...shown.data,
              items: shown.data.items.filter((item) => item.slug !== slug),
              total: shown.data.total - 1,
            },
          }
        : shown,
    )
    again()
  }

  if (!result && !slow) return null
  if (result && !result.ok && ['not_found', 'login_required'].includes(result.failure.kind)) {
    return null
  }
  // The title is marked with its own language, so it is not simply filled in.
  const [lead, tail] = t('unfavorited').split('{title}')
  return (
    <section className={styles.section} aria-labelledby="my-favorites">
      <h2 id="my-favorites" ref={heading} tabIndex={-1} className={styles.sectionTitle}>
        {t('favorites')}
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
        {list && wentOffline && <span>{t('offlinePost')}</span>}
        {list && removed && (
          <span>
            {lead}
            <span lang={htmlLang(removed.language)}>{removed.title}</span>
            {tail}
          </span>
        )}
      </div>
      {list?.total === 0 && (
        <div className={styles.notice}>
          <span>{t('noFavorites')}</span>
          <Link className={styles.action} href="/">
            {t('backHome')}
          </Link>
        </div>
      )}
      {list && list.items.length > 0 && (
        <ul className={styles.list}>
          {list.items.map((item) => (
            <li key={item.slug} className={styles.item}>
              <div className={styles.itemText}>
                <a
                  className={`${styles.action} ${styles.titleLink}`}
                  href={`/posts/${item.slug}/`}
                  lang={htmlLang(item.language)}
                >
                  {item.title}
                </a>
                <p className={styles.meta}>
                  {t('favoritedOn', { date: formatDate(item.favoritedAt) })}
                </p>
              </div>
              <button
                type="button"
                ref={(element) => {
                  if (element) buttons.current.set(item.slug, element)
                  else buttons.current.delete(item.slug)
                }}
                className={styles.button}
                aria-label={t('unfavoriteTitle', { title: item.title })}
                aria-disabled={removing !== null || mustWait}
                aria-describedby={mustWait ? noticeId : undefined}
                onClick={() => void remove(item)}
              >
                {t('unfavorite')}
              </button>
              <div
                id={problem?.slug === item.slug ? noticeId : undefined}
                className={styles.notice}
                role="status"
              >
                {problem?.slug === item.slug && (
                  <Notice
                    failure={problem.failure}
                    authUrl={authUrl}
                    other={t('notSaved')}
                    onRetry={() => {
                      // The retry button is about to go.
                      buttons.current.get(item.slug)?.focus()
                      void remove(item)
                    }}
                    onExpire={() => setProblem(null)}
                  />
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {list && list.total > 0 && (
        <Pagination page={page} pages={Math.ceil(list.total / PAGE_SIZE)} base="/me" />
      )}
    </section>
  )
}
