'use client'

import type { Category } from '@/lib/categories'
import { useDocumentTitle } from '@/lib/i18n/DocumentTitle'
import { useI18n } from '@/lib/i18n/LanguageProvider'
import { categoryLabel } from './categoryLabels'

/** The tab title of a category page, following the language without a reload. */
export function CategoryTitle({ category }: { category: Category }) {
  useDocumentTitle(`${categoryLabel(useI18n().lang, category)} · curryxu`)
  return null
}
