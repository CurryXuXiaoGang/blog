'use client'

import { useEffect, useRef, useState } from 'react'
import { Pagination, PostList } from '@/features/post-listing'
import { Notice, reactionText, useRestored } from '@/features/post-reactions'
import { useAccountEntry } from '@/lib/account/AccountEntryProvider'
import { listFollowedPosts, type FollowedPostPage } from '@/lib/api-client'
import { useI18n } from '@/lib/i18n/LanguageProvider'
import { loginUrl } from '@/lib/login'
import { callReader, type ReaderResult } from '@/lib/reader-api'
import styles from './following.module.css'
import { followingText } from './followText'

/**
 * The published posts of the people the reader follows. The browser reads them, so that the page
 * the server sends is the same for everyone. Links are plain anchors and nothing is fetched ahead:
 * an address asked for on its own would tell the logs whom the reader follows (design D20).
 */
export default function FollowingList({ page }: { page: number }) {
  const { entry, authUrl } = useAccountEntry()
  const { lang } = useI18n()
  const signedIn = entry === 'signed-in'
  // Goes up to read the same page again.
  const [turn, setTurn] = useState(0)
  const [result, setResult] = useState<ReaderResult<FollowedPostPage> | null>(null)
  const [slow, setSlow] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const again = () => setTurn((n) => n + 1)

  useEffect(() => {
    if (!signedIn) return
    let left = false
    const timer = setTimeout(() => setSlow(true), 1000)
    void callReader(authUrl, (options) => listFollowedPosts({ ...options, query: { page } })).then(
      (answer) => {
        if (left) return
        clearTimeout(timer)
        setResult(answer)
      },
    )
    return () => {
      // What was read, and what is still on its way, was for whoever asked.
      left = true
      clearTimeout(timer)
      setResult(null)
      setSlow(false)
    }
  }, [authUrl, signedIn, page, turn])
  // Someone else may be signed in by now.
  useRestored(again)

  const text = followingText[lang]
  const failure = result && !result.ok ? result.failure : null
  const signedOut = entry === 'signed-out' || failure?.kind === 'login_required'
  const list = !signedOut && result?.ok ? result.data : null
  const waiting = signedIn && !result && slow

  return (
    <div ref={box} tabIndex={-1} className={styles.following}>
      {/* Always in the page, so that screen readers notice what comes into it. */}
      <div className={styles.status} role="status">
        {waiting && <span className={styles.srOnly}>{reactionText(lang, 'loading')}</span>}
        {failure && !signedOut && (
          <Notice
            failure={failure}
            authUrl={authUrl}
            other={reactionText(lang, 'readFailed')}
            onRetry={() => {
              // The retry button is about to go.
              box.current!.focus()
              again()
            }}
            onExpire={again}
          />
        )}
      </div>
      {waiting && (
        <div className={styles.skeleton} data-skeleton aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
      )}
      {signedOut && (
        <div className={styles.state}>
          <p>{text.signedOut}</p>
          {/* The same address as the header's link: nothing says where it was clicked. Only a
              browser gets here, as the server does not know who is signed in. */}
          <a className={styles.link} href={loginUrl(authUrl, window.location.href)}>
            {reactionText(lang, 'signIn')}
          </a>
        </div>
      )}
      {list && list.followed > 0 && (
        <p className={styles.count}>
          <span>
            {text[list.followed === 1 ? 'followedOne' : 'followedMany'].replace(
              '{n}',
              String(list.followed),
            )}
          </span>
          <a className={styles.link} href="/me">
            {text.manage}
          </a>
        </p>
      )}
      {list && list.total === 0 && (
        <div className={styles.state}>
          <p>{list.followed === 0 ? text.followsNobody : text.noPosts}</p>
        </div>
      )}
      {list && list.total > 0 && (
        <>
          {/* No pictures: the address of one, which reaches the access logs, would tell whose
              post is listed here (add-author-follows D19). */}
          {list.items.length > 0 && <PostList posts={list.items} withCovers={false} />}
          {/* Past the end, after unfollowing: the way back is still there. */}
          <Pagination
            page={page}
            pages={Math.max(page, Math.ceil(list.total / list.pageSize))}
            base="/following"
          />
        </>
      )}
    </div>
  )
}
