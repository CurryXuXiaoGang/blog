'use client'

import { useI18n } from '@/lib/i18n/LanguageProvider'
import styles from './PostList.module.css'

type Props = {
  page: number
  pages: number
  /** The path the page number is added to. */
  base?: string
}

export default function Pagination({ page, pages, base = '/' }: Props) {
  const { t } = useI18n()
  if (pages <= 1) return null
  return (
    <nav className={styles.pagination} aria-label={t('pagination')}>
      {page > 1 && (
        <a className={styles.pageStep} href={`${base}?page=${page - 1}`}>
          {t('previousPage')}
        </a>
      )}
      <span>{t('pageNumber', { n: page })}</span>
      {page < pages && (
        <a className={styles.pageStep} href={`${base}?page=${page + 1}`}>
          {t('nextPage')}
        </a>
      )}
    </nav>
  )
}
