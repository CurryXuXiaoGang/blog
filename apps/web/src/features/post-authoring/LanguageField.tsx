'use client'

import { useId } from 'react'
import { htmlLang, type Lang } from '@/lib/i18n/lang'
import { LANGUAGE_NAMES } from './messages'
import { useWriteText } from './useWriteText'
import styles from './write.module.css'

type Props = {
  /** Undefined: what the post has is not known, so neither is chosen. */
  value: Lang | undefined
  onChange(language: Lang): void
  error?: string
  disabled?: boolean
}

/** The language the post is written in. */
export default function LanguageField({ value, onChange, error, disabled }: Props) {
  const id = useId()
  const t = useWriteText()
  return (
    <fieldset
      className={styles.language}
      aria-describedby={[error && `${id}-error`, `${id}-hint`].filter(Boolean).join(' ')}
    >
      <legend className={styles.label}>{t('fieldLanguage')}</legend>
      <div className={styles.languages}>
        {(Object.keys(LANGUAGE_NAMES) as Lang[]).map((lang) => (
          <label key={lang} className={styles.languageChoice}>
            <input
              type="radio"
              name={id}
              checked={value === lang}
              disabled={disabled}
              onChange={() => onChange(lang)}
            />
            <span lang={htmlLang(lang)}>{LANGUAGE_NAMES[lang]}</span>
          </label>
        ))}
      </div>
      {error && (
        <p id={`${id}-error`} className={`${styles.hint} ${styles.error}`}>
          {error}
        </p>
      )}
      <p id={`${id}-hint`} className={styles.hint}>
        {t('languageHint')}
      </p>
    </fieldset>
  )
}
