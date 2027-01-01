import type { ReactNode } from 'react'
import styles from './rail.module.css'

export type RailIcons = Record<'like' | 'favorite' | 'share', ReactNode>

type Props = {
  action: keyof RailIcons
  icon: ReactNode
  /** The name read out and shown on hover. */
  label: string
  count?: string
  /** Absent while it is not known, and on a button that does not stay pressed. */
  pressed?: boolean
  /** Cannot be used now. It still takes the focus and the click, to say why. */
  waiting?: boolean
  describedBy?: string
  onClick?(): void
}

/**
 * One button of the action rail; the same size before and after its script arrives. Not a client
 * component: the server draws the first ones, and the browser downloads it with the buttons' script.
 */
export default function RailButton(props: Props) {
  const { action, icon, label, count, pressed, waiting = false, describedBy, onClick } = props
  return (
    <button
      type="button"
      className={styles.button}
      data-action={action}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      aria-disabled={waiting}
      aria-describedby={describedBy}
      onClick={onClick}
    >
      {icon}
      {count !== undefined && (
        <span className={styles.count} aria-hidden="true">
          {count}
        </span>
      )}
    </button>
  )
}
