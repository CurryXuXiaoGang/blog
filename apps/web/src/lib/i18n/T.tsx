'use client'

import { useI18n } from './LanguageProvider'
import type { MessageKey } from './messages'

/** One interface string, for server components: it follows the language without a reload. */
export function T({ k, v }: { k: MessageKey; v?: Record<string, string | number> }) {
  const { t } = useI18n()
  return t(k, v)
}
