'use client'

import { useAccountEntry } from '@/lib/account/AccountEntryProvider'
import { useI18n } from '@/lib/i18n/LanguageProvider'
import { loginUrl } from '@/lib/login'
import styles from './WriteEntry.module.css'

/**
 * The home page's link to the writing page. With open writing on (`open`) it is there for
 * everybody, and takes whoever is not signed in by way of the login page (add-open-writing D16).
 */
export function WriteEntry({ className, open = false }: { className: string; open?: boolean }) {
  const { entry, authUrl } = useAccountEntry()
  const { t } = useI18n()
  if (!open && entry !== 'signed-in') return null
  // Never 'signed-out' on the server, so there is a window to read the site's address from.
  const href =
    entry === 'signed-out' ? loginUrl(authUrl, `${window.location.origin}/write`) : '/write'
  // Why not Link: it would fetch the writing page ahead on every visit to the home page.
  return (
    <a className={`${styles.write} ${className}`} href={href}>
      {t('writeEntry')}
    </a>
  )
}
