'use client'

import { useEffect, useRef } from 'react'
import { CATEGORIES, type Category } from '@/lib/categories'
import { categoryLabel } from '@/lib/category-labels'
import { useI18n } from '@/lib/i18n/LanguageProvider'
import { NAV_TEXT } from './categoryLabels'
import styles from './CategoryNav.module.css'

// Line drawings on a 24×24 grid, from the approved mock-up.
const ALL_ICON = (
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M15.5 8.5l-2 5-5 2 2-5z" />
  </>
)

const RANKING_ICON = <path d="M5 20v-8M12 20V4M19 20v-5" />

const ICONS: Record<Category, React.ReactNode> = {
  AI: <path d="M11 4l1.8 5.2L18 11l-5.2 1.8L11 18l-1.8-5.2L4 11l5.2-1.8zM18.5 16v4M16.5 18h4" />,
  软件: <path d="M8 7l-5 5 5 5M16 7l5 5-5 5M13.5 5l-3 14" />,
  硬件: (
    <>
      <rect x="6" y="6" width="12" height="12" rx="2" />
      <path d="M9.5 2.5V6M14.5 2.5V6M9.5 18v3.5M14.5 18v3.5M2.5 9.5H6M2.5 14.5H6M18 9.5h3.5M18 14.5h3.5" />
    </>
  ),
  具身智能: (
    <>
      <rect x="4.5" y="8" width="15" height="11" rx="3" />
      <path d="M12 8V4.5M9 12.5v2M15 12.5v2M2 12.5v3M22 12.5v3" />
    </>
  ),
  开发工具: (
    <>
      <rect x="3" y="4.5" width="18" height="15" rx="2" />
      <path d="M7 9.5l3 2.5-3 2.5M12.5 15H17" />
    </>
  ),
  项目管理: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M8 8v8M12 8v4M16 8v6" />
    </>
  ),
  职场: (
    <>
      <rect x="3" y="7.5" width="18" height="12.5" rx="2" />
      <path d="M9 7.5v-3h6v3M3 13h18" />
    </>
  ),
  商业: <path d="M3 17l6-6 4 4 8-8M15.5 7H21v5.5" />,
  生活: (
    <>
      <path d="M5 9h12v6a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4z" />
      <path d="M17 10.5h1.5a2.5 2.5 0 0 1 0 5H17M9 3v2.5M13 3v2.5" />
    </>
  ),
}

const Icon = ({ children }: { children: React.ReactNode }) => (
  <svg
    className={styles.icon}
    aria-hidden="true"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    {children}
  </svg>
)

/** Scrolls the row, and only the row, until `item` is in its middle. */
function centre(row: Element, item: Element) {
  const outer = row.getBoundingClientRect()
  const inner = item.getBoundingClientRect()
  row.scrollLeft += inner.left + inner.width / 2 - (outer.left + outer.width / 2)
}

// A browser leaves an item that already shows in part where it is. Keyboard focus only: a row
// that moves under a pointer takes the link away before the click lands.
function reveal({ currentTarget: row, target }: React.FocusEvent<HTMLUListElement>) {
  if (!target.matches(':focus-visible')) return
  const outer = row.getBoundingClientRect()
  const inner = target.getBoundingClientRect()
  const whole = inner.left >= outer.left && inner.left + inner.width <= outer.left + outer.width
  if (!whole) centre(row, target)
}

type Props = {
  current: Category | 'ranking' | null
  /** The ranking is there: the views are counted. */
  ranking?: boolean
}

/** The categories, then all tags and the archive; `current` null is the home page's "All". */
export default function CategoryNav({ current, ranking }: Props) {
  const { lang, t } = useI18n()
  const list = useRef<HTMLUListElement>(null)

  // Not scrollIntoView: that would scroll the whole page up or down too (design D9).
  useEffect(() => {
    const row = list.current
    const item = row?.querySelector('[aria-current="page"]')
    if (!row || !item || row.scrollWidth <= row.clientWidth) return
    centre(row, item)
  }, [current, lang])

  const items = [
    ...(ranking
      ? [
          {
            category: 'ranking',
            href: '/ranking',
            label: NAV_TEXT[lang].ranking,
            icon: RANKING_ICON,
          },
        ]
      : []),
    { category: null, href: '/', label: NAV_TEXT[lang].all, icon: ALL_ICON },
    ...CATEGORIES.map((category) => ({
      category,
      href: `/tags?${new URLSearchParams({ name: category })}`,
      label: categoryLabel(lang, category),
      icon: ICONS[category],
    })),
  ]

  return (
    <nav className={styles.nav} aria-label={NAV_TEXT[lang].nav}>
      <ul ref={list} className={styles.list} onFocus={reveal}>
        {/* Plain anchors: every visit asks the server. */}
        {items.map(({ category, href, label, icon }) => (
          <li key={href} className={styles.item}>
            <a
              className={styles.category}
              href={href}
              aria-current={category === current ? 'page' : undefined}
            >
              <Icon>{icon}</Icon>
              {label}
            </a>
          </li>
        ))}
        <li className={styles.more}>
          <a className={styles.category} href="/tags">
            {t('allTags')}
          </a>
        </li>
        <li className={styles.more}>
          <a className={styles.category} href="/archive">
            {t('archive')}
          </a>
        </li>
      </ul>
    </nav>
  )
}
