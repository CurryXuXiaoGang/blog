'use client'

import { useDocumentTitle } from '@/lib/i18n/DocumentTitle'
import { useI18n } from '@/lib/i18n/LanguageProvider'
import * as guidelines from './guidelines'
import { openWritingText } from './messages'
import styles from './open-writing.module.css'

const PRIVACY_URL = 'https://curryxu.com/legal/privacy'

export function Guidelines() {
  const { lang, t } = useI18n()
  const title = openWritingText(lang, 'guidelinesTitle')
  useDocumentTitle(`${title} · curryxu`)
  return (
    <div className={styles.page}>
      <h1 className={styles.title}>{title}</h1>
      <p className={styles.version}>
        {openWritingText(lang, 'guidelinesVersion', { date: guidelines.VERSION })}
      </p>
      <ol className={styles.list}>
        {guidelines[lang].map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ol>
      <a href={PRIVACY_URL} className={styles.link}>
        {t('privacy')}
      </a>
    </div>
  )
}
