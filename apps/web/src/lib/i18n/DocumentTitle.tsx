'use client'

import { useEffect } from 'react'
import { useI18n } from './LanguageProvider'
import type { MessageKey } from './messages'

/** The tab title follows the language button: generateMetadata only answers for a request. */
export function DocumentTitle({ k }: { k: MessageKey }) {
  const title = useI18n().t(k)
  useEffect(() => {
    document.title = title
  }, [title])
  return null
}
