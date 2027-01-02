'use client'

import { useEffect, type ReactNode } from 'react'
import styles from './notice.module.css'

export type NoticeProps = {
  open: boolean
  /** The word on the close button. */
  close: string
  /** The reader closed it: the focus returns to the button it came from. */
  onClose(): void
  /** Names the message, for the buttons it explains. */
  id?: string
  children: ReactNode
}

/**
 * A notice beside the rail, which moves nothing and takes no focus. Closing only hides it: what it
 * says is still true, and the buttons still point at it (design D16).
 */
export default function RailNotice({ open, close, onClose, id, children }: NoticeProps) {
  useEffect(() => {
    if (!open) return
    const key = (event: KeyboardEvent) => {
      // Wherever the focus is: a click does not move it to a button in every browser.
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [open, onClose])

  // The status region stays, so that screen readers notice what comes into it.
  return (
    <div className={styles.status} role="status">
      {children && (
        <div className={styles.tip} hidden={!open}>
          <div id={id} className={styles.message}>
            {children}
          </div>
          <button type="button" className={styles.tipButton} onClick={onClose}>
            {close}
          </button>
        </div>
      )}
    </div>
  )
}
