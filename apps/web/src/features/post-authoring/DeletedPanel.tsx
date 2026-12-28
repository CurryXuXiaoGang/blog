import styles from './write.module.css'

type Props = { onSaveAsNew(): void; onAbandon(): void }

/** The draft was deleted elsewhere; what is written here is all there is of it (design D17). */
export default function DeletedPanel({ onSaveAsNew, onAbandon }: Props) {
  return (
    <div className={styles.tip}>
      <p role="alert" className={styles.text}>
        这篇草稿已经删除。
      </p>
      <div className={styles.choices}>
        <button type="button" className={styles.button} onClick={onSaveAsNew}>
          另存为新草稿
        </button>
        <button type="button" className={styles.button} onClick={onAbandon}>
          丢弃本机内容
        </button>
      </div>
    </div>
  )
}
