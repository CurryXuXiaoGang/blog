'use client'

import { useI18n } from '@/lib/i18n/LanguageProvider'
import { subscribeText, type SubscribeKey } from './messages'

/** One string of /subscribe, in the language being shown. */
export function SubscribeText({ k }: { k: SubscribeKey }) {
  return subscribeText(useI18n().lang, k)
}
