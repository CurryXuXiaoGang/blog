'use client'

import type { Category } from '@/lib/categories'
import { categoryLabel } from '@/lib/category-labels'
import { useI18n } from '@/lib/i18n/LanguageProvider'

/** A category's name for server components: it follows the language without a reload. */
export function CategoryName({ category }: { category: Category }) {
  return categoryLabel(useI18n().lang, category)
}
