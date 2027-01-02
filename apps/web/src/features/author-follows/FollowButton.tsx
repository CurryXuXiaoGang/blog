'use client'

import { useEffect, useState, type ComponentType } from 'react'
import { useI18n } from '@/lib/i18n/LanguageProvider'
import styles from './follow.module.css'
import { followText } from './followText'

/**
 * The part of the follow button that the first screen downloads: the button as the server draws
 * it. What it does comes in a chunk of its own (design D9).
 */
export default function FollowButton({ handle }: { handle: string }) {
  const { lang } = useI18n()
  const [Control, setControl] = useState<ComponentType<{ handle: string }> | null>(null)
  const [turn, setTurn] = useState(0)
  const [lost, setLost] = useState(false)

  useEffect(() => {
    let left = false
    import('./FollowControl').then(
      (chunk) => {
        if (!left) setControl(() => chunk.default)
      },
      () => {
        if (!left) setLost(true)
      },
    )
    return () => {
      left = true
    }
  }, [turn])

  return (
    <div className={styles.follow}>
      {Control ? (
        // Keyed: the button of one author keeps nothing of another's.
        <Control key={handle} handle={handle} />
      ) : (
        <button
          type="button"
          className={styles.button}
          aria-pressed={false}
          // A script that did not arrive is asked for again by a click.
          aria-disabled={!lost}
          onClick={() => {
            if (!lost) return
            setLost(false)
            setTurn((n) => n + 1)
          }}
        >
          {followText[lang].follow}
        </button>
      )}
    </div>
  )
}
