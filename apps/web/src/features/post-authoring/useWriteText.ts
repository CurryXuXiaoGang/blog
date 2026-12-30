'use client'

import { useCallback } from 'react'
import { useI18n } from '@/lib/i18n/LanguageProvider'
import { write, type WriteKey } from './messages'

export type Translate = (key: WriteKey, values?: Record<string, string | number>) => string

/** The writing pages' words in the language being shown. */
export function useWriteText(): Translate {
  const { lang } = useI18n()
  return useCallback<Translate>((key, values) => write(lang, key, values), [lang])
}
