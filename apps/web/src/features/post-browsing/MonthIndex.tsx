'use client'

import type { MonthCount } from '@/lib/api-client'
import { useI18n } from '@/lib/i18n/LanguageProvider'
import styles from './browse.module.css'
import { monthLabel } from './monthLabel'

/** A month's name, following the interface language without a reload. */
export function MonthName({ month }: { month: string }) {
  return monthLabel(useI18n().lang, month)
}

type Props = {
  months: MonthCount[]
  /** The month whose articles are shown. */
  current: string
}

/** Every month with articles, newest first as the API lists them. */
export default function MonthIndex({ months, current }: Props) {
  const { t } = useI18n()
  return (
    <ul className={styles.months}>
      {months.map(({ month, count }) => (
        <li key={month}>
          <a
            className={styles.month}
            href={`/archive?month=${month}`}
            aria-current={month === current ? 'page' : undefined}
          >
            <MonthName month={month} />
          </a>{' '}
          <span className={styles.count}>
            {t(count === 1 ? 'onePost' : 'postCount', { n: count })}
          </span>
        </li>
      ))}
    </ul>
  )
}
