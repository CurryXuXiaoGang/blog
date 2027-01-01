'use client'

import { useId, useState } from 'react'
import { ConfirmDialog, writeStyles as styles } from '@/features/post-authoring'
import type { AdminKey } from './messages'
import { useAdminText } from './useAdminText'

const LONGEST = 500

type Props = {
  title: string
  lines: string[]
  confirm: string
  busy: boolean
  /** Why it was not done; what was typed stays. */
  failed: string | null
  /** What the server said of the reason itself. */
  rejected: AdminKey | null
  tone?: 'primary' | 'plain'
  onConfirm(reason: string): void
  onCancel(): void
}

/** Asks before something a writer is told the reason of. */
export default function ReasonDialog(props: Props) {
  const { title, lines, confirm, busy, failed, rejected, tone, onConfirm, onCancel } = props
  const [typed, setTyped] = useState('')
  const [problem, setProblem] = useState<AdminKey | null>(null)
  const id = useId()
  const t = useAdminText()
  const wrong = problem ?? rejected

  function send() {
    const reason = typed.trim()
    // Counted in code points, as the server counts them.
    const found: AdminKey | null = !reason
      ? 'reasonRequired'
      : [...reason].length > LONGEST
        ? 'reasonTooLong'
        : null
    setProblem(found)
    if (!found) onConfirm(reason)
  }

  return (
    <ConfirmDialog
      open
      title={title}
      lines={lines}
      confirm={confirm}
      cancel={t('cancel')}
      busy={busy}
      tone={tone}
      onConfirm={send}
      onCancel={onCancel}
    >
      <label className={styles.label} htmlFor={id}>
        {t('reason')}
      </label>
      <textarea
        id={id}
        className={styles.input}
        rows={4}
        value={typed}
        readOnly={busy}
        aria-invalid={wrong ? true : undefined}
        aria-describedby={wrong ? `${id}-wrong` : undefined}
        onChange={(event) => {
          setTyped(event.target.value)
          setProblem(null)
        }}
      />
      {wrong && (
        <p id={`${id}-wrong`} role="alert" className={`${styles.hint} ${styles.error}`}>
          {t(wrong)}
        </p>
      )}
      {failed && (
        <p role="alert" className={`${styles.text} ${styles.failure}`}>
          {failed}
        </p>
      )}
    </ConfirmDialog>
  )
}
