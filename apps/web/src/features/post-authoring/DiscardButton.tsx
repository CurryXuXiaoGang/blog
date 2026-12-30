import { useState } from 'react'
import ConfirmDialog from './ConfirmDialog'
import { dropConfirm } from './confirmText'
import { useWriteText } from './useWriteText'
import styles from './write.module.css'

type Props = {
  /** The title of what is thrown away. */
  title: string
  children: string
  describedBy?: string
  onDiscard(): void
}

/** Throws away unsaved content of this device, once the author has said so. */
export default function DiscardButton({ title, children, describedBy, onDiscard }: Props) {
  const [open, setOpen] = useState(false)
  const t = useWriteText()
  return (
    <>
      <button
        type="button"
        className={styles.button}
        aria-describedby={describedBy}
        onClick={() => setOpen(true)}
      >
        {children}
      </button>
      <ConfirmDialog
        {...dropConfirm(title, t)}
        authored={title.trim()}
        open={open}
        busy={false}
        tone="danger"
        onConfirm={() => {
          setOpen(false)
          onDiscard()
        }}
        onCancel={() => setOpen(false)}
      />
    </>
  )
}
