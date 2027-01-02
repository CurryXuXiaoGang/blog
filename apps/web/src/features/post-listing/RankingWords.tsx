'use client'

import { useI18n } from '@/lib/i18n/LanguageProvider'
import { RANKING_TEXT } from './rankingText'

/** A text of the ranking page, following the language without a reload. */
export function RankingWords({ k }: { k: 'heading' | 'empty' }) {
  return RANKING_TEXT[useI18n().lang][k]
}
