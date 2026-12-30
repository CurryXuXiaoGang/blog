'use client'

import type { AdminPost } from '@/lib/api-client'
import { useWriteText } from './useWriteText'
import styles from './write.module.css'

const TONES = {
  draft: undefined,
  published: styles.live,
  unpublished: styles.changed,
}

/** The status of a post in words, the same in the list and on the edit page. */
export default function StatusBadge({ status }: { status: AdminPost['status'] }) {
  const t = useWriteText()
  return <span className={`${styles.badge} ${TONES[status] ?? ''}`}>{t(status)}</span>
}
