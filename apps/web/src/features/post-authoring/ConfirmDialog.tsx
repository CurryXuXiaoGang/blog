'use client'

import { useEffect, useId, useRef, type ReactNode } from 'react'
import { htmlLang, type Lang } from '@/lib/i18n/lang'
import type { ConfirmText } from './confirmText'
import styles from './write.module.css'

type Props = Omit<ConfirmText, 'lines'> & {
  /** The first is a paragraph, the rest a list. */
  lines: ReactNode[]
  open: boolean
  /** Said after the list. */
  closing?: string
  /** What is asked for before the answer can be yes, such as a reason. */
  children?: ReactNode
  /** What the author wrote, quoted in the first line: marked so that it is read as it is. */
  authored?: string
  /** The language of the post `authored` is from; unknown counts as Chinese. */
  language?: Lang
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
    children,
    authored,
    language,
    confirm,
    cancel,
    busy,
    tone = 'primary',
    onConfirm,
    onCancel,
  } = props
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const [first = '', ...rest] = lines
  // A closed dialog is not shown, and its copy of a title must not pass for the one on the page.
  const at = open && authored && typeof first === 'string' ? first.indexOf(authored) : -1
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
      <p className={styles.text}>
        {authored && typeof first === 'string' && at >= 0 ? (
          <>
            {first.slice(0, at)}
            <span lang={htmlLang(language ?? 'zh')}>{authored}</span>
            {first.slice(at + authored.length)}
          </>
        ) : (
          first
        )}
      </p>
      {rest.length > 0 && (
        <ul className={styles.consequences}>
          {rest.map((line, index) => (
            // two posts can have the same title
            <li key={index}>{line}</li>
          ))}
        </ul>
      )}
      {closing && <p className={styles.text}>{closing}</p>}
      {children}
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
