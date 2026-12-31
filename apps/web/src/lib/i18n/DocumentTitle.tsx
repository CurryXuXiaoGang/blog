'use client'

import { useLayoutEffect } from 'react'
import { useI18n } from './LanguageProvider'
import type { MessageKey } from './messages'

/**
 * The tab title follows the language the page is using. generateMetadata answers in the language
 * of the cookie, and its title lands after a change of page — an old prefetched copy, or another
 * tab having changed the cookie — so it is put back whenever it does.
 */
export function useDocumentTitle(title: string): void {
  // A layout effect: it stops watching in the same commit that leaves the page, before the next
  // page's title could be taken for a stale one.
  useLayoutEffect(() => {
    const keep = () => {
      if (document.title !== title) document.title = title
    }
    keep()
    const watcher = new MutationObserver(keep)
    watcher.observe(document.head, { childList: true, characterData: true, subtree: true })
    return () => watcher.disconnect()
  }, [title])
}

/** `useDocumentTitle` for server components, with a title from the public table. */
export function DocumentTitle({ k, v }: { k: MessageKey; v?: Record<string, string> }) {
  useDocumentTitle(useI18n().t(k, v))
  return null
}
