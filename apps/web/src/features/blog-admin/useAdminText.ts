'use client'

import { useCallback } from 'react'
import { useI18n } from '@/lib/i18n/LanguageProvider'
import { adminText, type AdminKey } from './messages'

export type AdminTranslate = (key: AdminKey, values?: Record<string, string | number>) => string

export function useAdminText(): AdminTranslate {
  const { lang } = useI18n()
  return useCallback<AdminTranslate>((key, values) => adminText(lang, key, values), [lang])
}
