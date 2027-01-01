'use client'

import { AuthNotice, isIdentityFailure, writeStyles as styles } from '@/features/post-authoring'
import type { AdminFailure } from '@/lib/admin-api'
import { useAdminText } from './useAdminText'

type Props = {
  /** Null while nothing has been answered. */
  failure: AdminFailure | null
  loading: boolean
  authUrl: string
  onRetry(): void
}

/** Loading, and why there is nothing to show. */
export default function ReadState({ failure, loading, authUrl, onRetry }: Props) {
  const t = useAdminText()
  return (
    <div role="status">
      {loading && <p className={styles.text}>{t('loading')}</p>}
      {failure && <AuthNotice failure={failure} authUrl={authUrl} onRetry={onRetry} />}
      {failure && !isIdentityFailure(failure) && (
        <div className={`${styles.card} ${styles.notice}`}>
          <p className={styles.text}>{t('failed')}</p>
          <button type="button" className={styles.button} onClick={onRetry}>
            {t('retry')}
          </button>
        </div>
      )}
    </div>
  )
}
