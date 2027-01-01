'use client'

import { shortCount } from '@/lib/count'
import { useI18n } from '@/lib/i18n/LanguageProvider'
import { listingText } from './messages'
import styles from './PostList.module.css'

const EYE = (
  <>
    <path d="M2 12s3.8-6.5 10-6.5S22 12 22 12s-3.8 6.5-10 6.5S2 12 2 12z" />
    <circle cx="12" cy="12" r="2.8" />
  </>
)

const THUMB = (
  <path d="M7.5 10.5V20H4v-9.5zM7.5 10.5l4-7.5c1.7 0 2.6 1.1 2.6 2.7v3.8h4.7c1.3 0 2.2 1.1 1.9 2.4l-1.4 6.4c-.2 1-1.1 1.7-2.1 1.7H7.5" />
)

/** One number: its icon and short form for the eyes, the full words for a screen reader. */
function Stat({ icon, n, words }: { icon: React.ReactNode; n: number; words: string }) {
  return (
    <span className={styles.stat}>
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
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
