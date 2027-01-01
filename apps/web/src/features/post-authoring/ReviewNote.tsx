import type { AdminPost } from '@/lib/admin-api'
import { useWriteText } from './useWriteText'
import styles from './write.module.css'

/**
 * Where the post stands with the site owner: why it cannot be changed, or what to change. The
 * reason is shown as typed, and not marked with a language, as nobody said which one it is in.
 */
export default function ReviewNote({ review }: { review: AdminPost['review'] }) {
  const t = useWriteText()
  if (!review) return null
  return (
    <div className={styles.tip}>
      {review.state === 'pending' ? (
        <p className={styles.text}>{t('withdrawToEdit')}</p>
      ) : (
        <>
          <h2 className={styles.noteTitle}>{t('reviewReturned')}</h2>
          <p className={`${styles.text} ${styles.reason}`}>{review.reason}</p>
        </>
      )}
    </div>
  )
}
