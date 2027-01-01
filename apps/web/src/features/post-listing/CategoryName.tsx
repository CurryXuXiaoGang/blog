'use client'

import type { Category } from '@/lib/categories'
import { useI18n } from '@/lib/i18n/LanguageProvider'
import { categoryLabel } from './categoryLabels'

/** A category's name for server components: it follows the language without a reload. */
export function CategoryName({ category }: { category: Category }) {
  return categoryLabel(useI18n().lang, category)
}
