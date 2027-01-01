'use client'

import { shortCount } from '@/lib/count'
import { useI18n } from '@/lib/i18n/LanguageProvider'
import { listingText } from './messages'
import styles from './PostList.module.css'

const EYE = (
  <>
    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
    <circle cx="12" cy="12" r="3" />
  </>
)

const THUMB = (
  <path d="M7 10v11H3V10h4Zm0 0 5-8a2.5 2.5 0 0 1 2.5 2.5V9H19a2 2 0 0 1 2 2.3l-1.4 8a2 2 0 0 1-2 1.7H7" />
)

/** One number: its icon and short form for the eyes, the full words for a screen reader. */
function Stat({ icon, n, words }: { icon: React.ReactNode; n: number; words: string }) {
  return (
    <span className={styles.stat}>
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
      >
        {icon}
      </svg>
      <span aria-hidden="true">{shortCount(n)}</span>
      <span className={styles.srOnly}>{words}</span>
    </span>
  )
}

/** A post's views and likes. A number that is switched off is not there at all, not a 0. */
export default function ItemStats({
  views,
  likes,
}: {
  views?: number | null
  likes?: number | null
}) {
  const { lang } = useI18n()
  return (
    <>
      {views != null && (
        <Stat
          icon={EYE}
          n={views}
          words={listingText(lang, views === 1 ? 'oneView' : 'views', views)}
        />
      )}
      {likes != null && (
        <Stat
          icon={THUMB}
          n={likes}
          words={listingText(lang, likes === 1 ? 'oneLike' : 'likes', likes)}
        />
      )}
    </>
  )
}
