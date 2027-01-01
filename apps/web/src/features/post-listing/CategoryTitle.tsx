'use client'

import type { Category } from '@/lib/categories'
import { categoryLabel } from '@/lib/category-labels'
import { useDocumentTitle } from '@/lib/i18n/DocumentTitle'
import { useI18n } from '@/lib/i18n/LanguageProvider'

/** The tab title of a category page, following the language without a reload. */
export function CategoryTitle({ category }: { category: Category }) {
  useDocumentTitle(`${categoryLabel(useI18n().lang, category)} · curryxu`)
  return null
}
