'use client'

import { useI18n } from '@/lib/i18n/LanguageProvider'
import styles from './SortTabs.module.css'
import { SORT_TEXT } from './sortText'

type Props = {
  /** The address of the latest list. */
  base: string
  current: 'latest' | 'hot' | 'following'
  /** There is a most liked order. */
  hot: boolean
  /** Following authors is switched on. */
  following: boolean
}

/** The orders of a list, and the posts of the people the reader follows. */
export function SortTabs({ base, current, hot, following }: Props) {
  const text = SORT_TEXT[useI18n().lang]
  const hotHref = `${base}${base.includes('?') ? '&' : '?'}sort=hot`
  const tabs = [
    { id: 'latest', href: base, label: text.latest },
    ...(hot ? [{ id: 'hot', href: hotHref, label: text.hot }] : []),
    // One page for all lists: what a reader follows is not narrowed by category (design D5).
    ...(following ? [{ id: 'following', href: '/following', label: text.following }] : []),
  ]
  return (
    <nav
      className={following ? `${styles.tabs} ${styles.withFollowing}` : styles.tabs}
      aria-label={text.nav}
    >
      {/* Plain anchors: every visit asks the server. */}
      {tabs.map(({ id, href, label }) => (
        <a
          key={id}
          className={styles.tab}
          href={href}
          aria-current={id === current ? 'page' : undefined}
        >
          {label}
        </a>
      ))}
    </nav>
  )
}

/** The text of the heading of the home page's most liked list. */
export function HotHeading() {
  return SORT_TEXT[useI18n().lang].hotHeading
}

/** The text of the heading of the followed authors' list. */
export function FollowingHeading() {
  return SORT_TEXT[useI18n().lang].following
}
