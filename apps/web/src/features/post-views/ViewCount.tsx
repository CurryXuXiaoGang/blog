'use client'

import { useEffect } from 'react'
import { useI18n } from '@/lib/i18n/LanguageProvider'
import styles from './views.module.css'

/** How long the page has to be seen before it counts as read. */
const READ_MS = 5000

/** Calls `done` once, when the page has been visible for `ms` in all. Returns the way to stop. */
function afterVisible(ms: number, done: () => void): () => void {
  let left = ms
  let since = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  const stop = () => {
    clearTimeout(timer)
    document.removeEventListener('visibilitychange', follow)
  }
  function follow() {
    if (document.visibilityState !== 'visible') {
      if (timer !== undefined) left -= performance.now() - since
      clearTimeout(timer)
      timer = undefined
    } else if (timer === undefined) {
      since = performance.now()
      timer = setTimeout(() => {
        stop()
        done()
      }, left)
    }
  }
  document.addEventListener('visibilitychange', follow)
  follow()
  return stop
}

/**
 * The post's view count as the server read it, added to from the browser only. Without a count
 * the page does not render this, so nothing is counted either (design D1, D6).
 */
export default function ViewCount({ slug, views }: { slug: string; views: number }) {
  const { t } = useI18n()
  const number = views.toLocaleString('en-US')

  // The client is downloaded only now, to keep it out of every article's first load. A failure
  // is not shown, and nothing here tries again.
  useEffect(
    () =>
      afterVisible(READ_MS, () => {
        import('@/lib/api-client')
          .then(({ countPostView }) => countPostView({ path: { slug } }))
          .catch(() => {})
      }),
    [slug],
  )

  return (
    <span className={styles.views}>
      <span aria-hidden="true">
        <svg
          className={styles.icon}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
          <circle cx="12" cy="12" r="3" />
        </svg>
        {number}
      </span>
      <span className={styles.srOnly}>{t(views === 1 ? 'oneView' : 'views', { n: number })}</span>
    </span>
  )
}
