'use client'

import { useDocumentTitle } from '@/lib/i18n/DocumentTitle'
import type { Lang } from '@/lib/i18n/lang'
import { useI18n } from '@/lib/i18n/LanguageProvider'

/** A tab title that is not in the public table, following the language without a reload. */
export function ListingTitle({ titles }: { titles: Record<Lang, string> }) {
  useDocumentTitle(titles[useI18n().lang])
  return null
}
