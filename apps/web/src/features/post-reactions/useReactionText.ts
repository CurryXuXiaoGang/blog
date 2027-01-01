'use client'

import { useI18n } from '@/lib/i18n/LanguageProvider'
import { reactionText, type ReactionKey } from './messages'

/** This feature's words in the language being shown. */
export function useReactionText() {
  const { lang } = useI18n()
  return (key: ReactionKey, values?: Record<string, string | number>) =>
    reactionText(lang, key, values)
}
