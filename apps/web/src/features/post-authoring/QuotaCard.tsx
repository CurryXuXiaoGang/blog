'use client'

import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import type { AdminApi, AdminResult } from '@/lib/admin-api'
import type { AdminQuota } from '@/lib/api-client'
import type { WriteKey } from './messages'
import { limitText, sizeText } from './usage'
import { useWriteText, type Translate } from './useWriteText'
import styles from './write.module.css'

type Item = {
  name: WriteKey
  used: number
  limit: number
  text: string
  /** What else the writer needs to know about this number. */
  note?: WriteKey
  /** How to make room again, said when this number is close to its limit. */
  free?: WriteKey
  /** The same, said only once the limit is reached. */
  freeWhenFull?: WriteKey
}

/** "24 / 200 MB": the unit is written once when both sides have it. */
function bytesText(used: number, limit: number, t: Translate): string {
  const total = limitText(limit)
  const [amount, unit] = sizeText(used, t).split(' ')
  return unit && total.endsWith(` ${unit}`)
    ? `${amount} / ${total}`
    : `${sizeText(used, t)} / ${total}`
}

function itemsOf(quota: AdminQuota, t: Translate): Item[] {
  const count = (name: WriteKey, key: WriteKey, used: number, limit: number | null | undefined) =>
    // An API from before this number does not report it.
    limit === null || limit === undefined
      ? []
      : [{ name, used, limit, text: t(key, { n: used, m: limit }) }]
  const daily = (items: Item[]) => items.map((item) => ({ ...item, note: 'quotaResets' as const }))
  return [
    {
      name: 'quotaImages',
      used: quota.imageBytes,
      limit: quota.imageBytesLimit,
      text: bytesText(quota.imageBytes, quota.imageBytesLimit, t),
      note: 'quotaImagesNote',
      free: 'quotaImagesFree',
    },
    ...daily(count('quotaUploads', 'quotaImageCount', quota.uploadsToday, quota.uploadsLimit)),
    ...count('quotaDrafts', 'quotaDraftCount', quota.drafts, quota.draftsLimit).map((item) => ({
      ...item,
      free: 'quotaDraftsFree' as const,
    })),
    ...count('quotaPending', 'quotaPostCount', quota.pendingReviews, quota.pendingReviewsLimit).map(
      (item) => ({ ...item, freeWhenFull: 'quotaPendingFree' as const }),
    ),
  ]
}

/** An invited writer's own usage next to their limits. */
export default function QuotaCard({ api }: { api: AdminApi }) {
  const t = useWriteText()
  const [result, setResult] = useState<AdminResult<AdminQuota> | null>(null)
  const [attempt, setAttempt] = useState(0)
  const headingRef = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    let current = true
    void api.quota().then((answer) => {
      if (current) setResult(answer)
    })
    return () => {
      current = false
    }
  }, [api, attempt])

  const retry = useCallback(() => {
    // The button goes away: the focus stays in the card.
    headingRef.current?.focus()
    setResult(null)
    setAttempt((n) => n + 1)
  }, [])

  const items = result?.ok ? itemsOf(result.data, t) : []
  const near = items.filter(({ used, limit }) => used >= limit * 0.8)

  return (
    <section className={`${styles.card} ${styles.quota}`} aria-labelledby="quota">
      <h2 ref={headingRef} id="quota" tabIndex={-1} className={styles.subtitle}>
        {t('quotaHeading')}
      </h2>
      {items.length > 0 && (
        <ul className={`${styles.list} ${styles.quotaItems}`}>
          {items.map(({ name, used, limit, text, note }) => (
            <li key={name}>
              <p className={styles.quotaLine}>
                <span>{t(name)}</span>
                <span>{text}</span>
              </p>
              <progress
                className={styles.meter}
                aria-label={t(name)}
                aria-valuetext={text}
                value={used}
                max={limit}
              />
              {note && <p className={styles.hint}>{t(note)}</p>}
            </li>
          ))}
        </ul>
      )}
      {/* There from the start, so that what appears in it is read out. */}
      <div role="status">
        {near.map(({ name, used, limit, free, freeWhenFull }) => (
          <Fragment key={name}>
            <p className={`${styles.hint} ${styles.changed}`}>
              {t(used >= limit ? 'quotaReached' : 'quotaNear', { name: t(name) })}
            </p>
            {free && <p className={styles.hint}>{t(free)}</p>}
            {freeWhenFull && used >= limit && <p className={styles.hint}>{t(freeWhenFull)}</p>}
          </Fragment>
        ))}
        {result && !result.ok && (
          <div className={styles.notice}>
            <p className={styles.text}>{t('quotaFailed')}</p>
            <button type="button" className={styles.button} onClick={retry}>
              {t('retry')}
            </button>
          </div>
        )}
      </div>
    </section>
  )
}
