import { useEffect, useId, type Ref } from 'react'
import type { AdminPost } from '@/lib/admin-api'
import { useWriteText } from './useWriteText'
import styles from './write.module.css'

type Props = {
  review: AdminPost['review']
  /** The last click on submitting stopped here, as the reason had not been shown yet. */
  stopped?: boolean
  /** Called once a reason is on the page, with when what was returned had been submitted. */
  onShown?: ((submittedAt: string) => void) | undefined
  /** To move the focus to it: a screen reader then says what has come up. */
  ref?: Ref<HTMLDivElement>
}

/**
 * Where the post stands with the site owner: why it cannot be changed, or what to change. The
 * reason is shown as typed, and not marked with a language, as nobody said which one it is in.
 */
export default function ReviewNote({ review, stopped, onShown, ref }: Props) {
  const id = useId()
  const t = useWriteText()
  const returnedAt = review?.state === 'returned' ? review.submittedAt : undefined
  useEffect(() => {
    if (returnedAt) onShown?.(returnedAt)
  }, [returnedAt, onShown])
  if (!review) return null
  if (review.state === 'pending') {
    return (
      <div
        ref={ref}
        tabIndex={-1}
        role="group"
        aria-labelledby={`${id}-waits`}
        className={styles.tip}
      >
        <p id={`${id}-waits`} className={styles.text}>
          {t('withdrawToEdit')}
        </p>
      </div>
    )
  }
  return (
    // Named and described, so that a screen reader says all of it when it gets the focus.
    <div
      ref={ref}
      tabIndex={-1}
      role="group"
      aria-labelledby={`${id}-title`}
      aria-describedby={stopped ? `${id}-stopped ${id}-reason` : `${id}-reason`}
      className={styles.tip}
    >
      <h2 id={`${id}-title`} className={styles.noteTitle}>
        {t('reviewReturned')}
      </h2>
      {stopped && (
        <p id={`${id}-stopped`} className={styles.text}>
          {t('notSubmitted')}
        </p>
      )}
      <p id={`${id}-reason`} className={`${styles.text} ${styles.reason}`}>
        {review.reason}
      </p>
    </div>
  )
}
