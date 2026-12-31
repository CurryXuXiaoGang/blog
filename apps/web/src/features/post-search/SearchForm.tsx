'use client'

import { useId } from 'react'
import { useI18n } from '@/lib/i18n/LanguageProvider'
import styles from './search.module.css'

type Props = {
  defaultValue?: string
  /** The element that says why these words cannot be searched for. */
  problemId?: string
}

/** The browser submits it, so it works without scripts and never while a word is being typed. */
export default function SearchForm({ defaultValue, problemId }: Props) {
  const { t } = useI18n()
  const id = useId()
  return (
    <form className={styles.form} role="search" action="/search" method="get">
      <label className={styles.label} htmlFor={id}>
        {t('searchPosts')}
      </label>
      <input
        id={id}
        className={styles.input}
        type="search"
        name="q"
        enterKeyHint="search"
        maxLength={50}
        placeholder={t('searchPosts')}
        defaultValue={defaultValue}
        aria-invalid={problemId ? true : undefined}
        aria-describedby={problemId}
      />
      <button className={styles.submit} type="submit">
        {t('search')}
      </button>
    </form>
  )
}
