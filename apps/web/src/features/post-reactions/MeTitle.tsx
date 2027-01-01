'use client'

import { useDocumentTitle } from '@/lib/i18n/DocumentTitle'
import styles from './reactions.module.css'
import { useReactionText } from './useReactionText'

/** The heading of /me, which also keeps the tab title in the language being shown. */
export default function MeTitle() {
  const t = useReactionText()
  useDocumentTitle(t('meTitle'))
  return <h1 className={styles.title}>{t('me')}</h1>
}
