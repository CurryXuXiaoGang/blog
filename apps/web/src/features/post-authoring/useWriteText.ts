'use client'

import { useCallback, useContext } from 'react'
import { useI18n } from '@/lib/i18n/LanguageProvider'
import { IsOwner } from './isOwner'
import { write, type WriteKey } from './messages'

export type Translate = (key: WriteKey, values?: Record<string, string | number>) => string

/** The writing pages' words in the language being shown, for the one they are shown to. */
export function useWriteText(): Translate {
  const { lang } = useI18n()
  const isOwner = useContext(IsOwner)
  return useCallback<Translate>((key, values) => write(lang, key, values, isOwner), [lang, isOwner])
}
