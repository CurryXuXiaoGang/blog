'use client'

import { useActionState, useEffect, useId, useRef, useState } from 'react'
import { deleteAccountAction } from '@/features/account/actions/delete-account'
import type { DeleteAccountState } from '@/features/account/actions/delete-account'
import { DELETE_CONFIRM_TITLE, DELETE_CONFIRM_BODY } from '@/features/account/delete-account-copy'
import { FormAlert } from '@/components/form/FormAlert'
import styles from './delete-account.module.css'

export function DeleteAccountPanel() {
  const [open, setOpen] = useState(false)
  const [state, dispatch, isPending] = useActionState<DeleteAccountState, FormData>(
    deleteAccountAction,
    null,
  )

  const panelId = useId()
  const headingId = useId()
  const entryRef = useRef<HTMLButtonElement>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  // Double-submit guard: same pattern as LoginForm
  const submittingRef = useRef(false)

  useEffect(() => {
    if (!isPending) {
      submittingRef.current = false
    }
  }, [isPending])

  useEffect(() => {
    if (open) {
      headingRef.current?.focus()
    }
  }, [open])

  function handleCancel() {
    setOpen(false)
    entryRef.current?.focus()
  }

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    if (submittingRef.current) {
      e.preventDefault()
      return
    }
    submittingRef.current = true
  }

  return (
    <div className={styles.root}>
      <button
        type="button"
        ref={entryRef}
        className={styles.entryButton}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen(true)}
      >
        注销账号
      </button>
      {open && (
        <section id={panelId} aria-labelledby={headingId} className={styles.panel}>
          <h2 id={headingId} ref={headingRef} tabIndex={-1} className={styles.heading}>
            {DELETE_CONFIRM_TITLE}
          </h2>
          <p className={styles.body}>{DELETE_CONFIRM_BODY}</p>
          {state?.ok === false && <FormAlert tone="danger">{state.message}</FormAlert>}
          <div className={styles.actions}>
            <button type="button" className={styles.cancelButton} onClick={handleCancel}>
              取消
            </button>
            <form action={dispatch} onSubmit={handleSubmit} className={styles.confirmForm}>
              <button type="submit" className={styles.confirmButton}>
                {isPending ? '注销中…' : '确认注销'}
              </button>
            </form>
          </div>
        </section>
      )}
    </div>
  )
}
