'use client'

import { useAccountEntry } from '@/lib/account/AccountEntryProvider'
import { useI18n } from '@/lib/i18n/LanguageProvider'
import styles from './WriteEntry.module.css'

export function WriteEntry({ className }: { className: string }) {
  const { entry } = useAccountEntry()
  const { t } = useI18n()
  if (entry !== 'signed-in') return null
  // Why not Link: it would fetch the writing page ahead on every visit to the home page.
  return (
    <a className={`${styles.write} ${className}`} href="/write">
      {t('writeEntry')}
    </a>
  )
}
