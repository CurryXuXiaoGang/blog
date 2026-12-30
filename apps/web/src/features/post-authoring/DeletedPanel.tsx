'use client'

import DiscardButton from './DiscardButton'
import { useWriteText } from './useWriteText'
import styles from './write.module.css'

type Props = { title: string; onSaveAsNew(): void; onAbandon(): void }

/** The draft was deleted elsewhere; what is written here is all there is of it (design D17). */
export default function DeletedPanel({ title, onSaveAsNew, onAbandon }: Props) {
  const t = useWriteText()
  return (
    <div className={styles.tip}>
      <p role="alert" className={styles.text}>
        {t('draftDeleted')}
      </p>
      <div className={styles.choices}>
        <button type="button" className={styles.button} onClick={onSaveAsNew}>
          {t('saveAsNew')}
        </button>
        <DiscardButton title={title} onDiscard={onAbandon}>
          {t('discardMine')}
        </DiscardButton>
      </div>
    </div>
  )
}
