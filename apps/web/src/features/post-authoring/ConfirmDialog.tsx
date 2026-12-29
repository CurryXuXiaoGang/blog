import { useEffect, useId, useRef } from 'react'
import type { ConfirmText } from './confirmText'
import styles from './write.module.css'

type Props = ConfirmText & {
  open: boolean
  /** Said after the list. */
  closing?: string
  /** The answer was yes and is being carried out: nothing can be clicked twice. */
  busy: boolean
  tone?: 'primary' | 'plain' | 'danger'
  onConfirm(): void
  onCancel(): void
}

/** Asks before something that cannot simply be taken back. The rest of the page waits. */
export default function ConfirmDialog(props: Props) {
  const {
    open,
    title,
    lines,
    closing,
    confirm,
    cancel,
    busy,
    tone = 'primary',
    onConfirm,
    onCancel,
  } = props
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

  // A second Esc closes a modal dialog without asking, so the key itself is refused while busy.
  useEffect(() => {
    if (!open || !busy) return
    const refuse = (event: KeyboardEvent) => {
      if (event.key === 'Escape') event.preventDefault()
    }
    window.addEventListener('keydown', refuse)
    return () => window.removeEventListener('keydown', refuse)
  }, [open, busy])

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
      // Should it close all the same, the answer is no.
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
          {rest.map((line, index) => (
            // two posts can have the same title
            <li key={index}>{line}</li>
          ))}
        </ul>
      )}
      {closing && <p className={styles.text}>{closing}</p>}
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
