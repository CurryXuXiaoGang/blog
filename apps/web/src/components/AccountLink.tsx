'use client'

import { usePathname } from 'next/navigation'
import { useEffect, useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'
import { useAccountEntry } from '@/lib/account/AccountEntryProvider'
import { useI18n } from '@/lib/i18n/LanguageProvider'
import { loginUrl } from '@/lib/login'
import styles from './SiteHeader.module.css'

// The address of this page is the browser's. Nothing announces a change of query or anchor, so
// whoever is about to use the address asks for it to be read again.
const readers = new Set<() => void>()
const subscribe = (read: () => void) => {
  readers.add(read)
  return () => readers.delete(read)
}
const readAgain = () => readers.forEach((read) => read())
const address = () => window.location.href
// The server does not know the whole address, and draws no 「登录」 anyway.
const noAddress = () => ''

/**
 * 「登录」 or 「账号」, as curryxu.com has it. Until the answer it holds the place unseen, as a link
 * to the account page, which is also what a reader without scripts gets (design D5, D6).
 */
export function AccountLink({ className, onClick }: { className: string; onClick?: () => void }) {
  const { entry, authUrl } = useAccountEntry()
  const { t } = useI18n()
  const pathname = usePathname()
  const current = useSyncExternalStore(subscribe, address, noAddress)
  // After a change of page, and again as the link is about to be used (design D7).
  useEffect(readAgain, [pathname])
  const signedOut = entry === 'signed-out'

  return (
    <a
      href={signedOut ? loginUrl(authUrl, current) : `${authUrl}/account`}
      className={entry === 'pending' ? `${className} ${styles.pending}` : className}
      // A click may come alone (assistive technology). The browser follows the href as soon as
      // the handlers are done, so the new one has to be in the page before then.
      onClick={() => {
        flushSync(readAgain)
        onClick?.()
      }}
      onPointerDown={readAgain}
      onFocus={readAgain}
    >
      {/* Both words share one cell, so the answer moves nothing. */}
      <span className={styles.accountLabel} data-other={t(signedOut ? 'account' : 'signIn')}>
        <span>{t(signedOut ? 'signIn' : 'account')}</span>
      </span>
    </a>
  )
}
