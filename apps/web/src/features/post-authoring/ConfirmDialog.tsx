import { useEffect, useId, useRef } from 'react'
import type { ConfirmText } from './confirmText'
import styles from './write.module.css'

type Props = ConfirmText & {
  open: boolean
  /** The answer was yes and is being carried out: nothing can be clicked twice. */
  busy: boolean
  tone?: 'primary' | 'plain' | 'danger'
  onConfirm(): void
  onCancel(): void
}

/** Asks before something that cannot simply be taken back. The rest of the page waits. */
export default function ConfirmDialog(props: Props) {
  const { open, title, lines, confirm, cancel, busy, tone = 'primary', onConfirm, onCancel } = props
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const [first, ...rest] = lines
  const tones = {
    primary: styles.primary,
    plain: styles.button,
    danger: `${styles.button} ${styles.danger}`,
  }

  useEffect(() => {
    if (!open) return
    const dialog = ref.current!
    dialog.showModal()
    // Closing it gives the focus back to the button it was opened with.
    return () => dialog.close()
  }, [open])

  const dismiss = () => {
    if (open && !busy) onCancel()
  }

  return (
    <dialog
      ref={ref}
      className={styles.dialog}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        dismiss()
      }}
      // A second Esc closes it whatever the page says.
      onClose={() => {
        if (!ref.current?.open) dismiss()
      }}
    >
      <h2 id={titleId} className={styles.dialogTitle}>
        {title}
      </h2>
      <p className={styles.text}>{first}</p>
      {rest.length > 0 && (
        <ul className={styles.consequences}>
          {rest.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      <div className={`${styles.choices} ${styles.answers}`}>
        <button type="button" className={styles.button} disabled={busy} onClick={onCancel}>
          {cancel}
        </button>
        <button type="button" className={tones[tone]} disabled={busy} onClick={onConfirm}>
          {confirm}
        </button>
      </div>
    </dialog>
  )
}
