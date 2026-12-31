'use client'

import { useEffect, useState } from 'react'
import { countPostView, getPostStats } from '@/lib/api-client'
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
 * The post's view count, read and added to from the browser only. Until it has been read there
 * is nothing to show and nothing is counted, which covers the switch being off (design D30).
 */
export default function ViewCount({ slug }: { slug: string }) {
  const { t } = useI18n()
  const [views, setViews] = useState<number | null>(null)

  useEffect(() => {
    let left = false
    let stop: (() => void) | undefined
    void getPostStats({ path: { slug } }).then(({ data }) => {
      if (left || !data) return
      setViews(data.views)
      // The answer is not looked at: a failed count is neither shown nor tried again.
      stop = afterVisible(READ_MS, () => void countPostView({ path: { slug } }))
    })
    return () => {
      left = true
      stop?.()
    }
  }, [slug])

  if (views === null) return null
  return (
    <p className={styles.views}>
      {t(views === 1 ? 'oneView' : 'views', { n: views.toLocaleString('en-US') })}
    </p>
  )
}
