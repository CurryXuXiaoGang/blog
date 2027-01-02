'use client'

import { useI18n } from '@/lib/i18n/LanguageProvider'
import styles from './SortTabs.module.css'
import { SORT_TEXT } from './sortText'

/** The two orders of a list; `base` is the address of the latest one. */
export function SortTabs({ base, hot }: { base: string; hot: boolean }) {
  const text = SORT_TEXT[useI18n().lang]
  const tabs = [
    { href: base, label: text.latest, current: !hot },
    { href: `${base}${base.includes('?') ? '&' : '?'}sort=hot`, label: text.hot, current: hot },
  ]
  return (
    <nav className={styles.tabs} aria-label={text.nav}>
      {/* Plain anchors: every visit asks the server. */}
      {tabs.map(({ href, label, current }) => (
        <a
          key={href}
          className={styles.tab}
          href={href}
          aria-current={current ? 'page' : undefined}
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
