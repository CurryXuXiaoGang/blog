'use client'

import { useEffect, useRef, useState, type ComponentType } from 'react'
import { readText } from '@/features/post-reactions/readMessages'
import { useI18n } from '@/lib/i18n/LanguageProvider'
import styles from './follow.module.css'
import { followText } from './followText'

type Control = ComponentType<{ handle: string; takeFocus: boolean }>

/**
 * The part of the follow button that the first screen downloads: the button as the server draws
 * it. What it does comes in a chunk of its own (design D9).
 */
export default function FollowButton({ handle }: { handle: string }) {
  const { lang } = useI18n()
  const [loaded, setLoaded] = useState<{ Control: Control; takeFocus: boolean } | null>(null)
  const [turn, setTurn] = useState(0)
  // The attempt at which the chunk last failed to arrive.
  const [lost, setLost] = useState<number | null>(null)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let left = false
    // What is shown now is about to be replaced, and takes the keyboard's place with it.
    const held = () => box.current!.contains(document.activeElement)
    import('./FollowControl')
      .then((chunk) => {
        if (!left) setLoaded({ Control: chunk.default, takeFocus: held() })
      })
      .catch(() => {
        if (left) return
        if (held()) box.current!.focus()
        setLost(turn)
      })
    return () => {
      left = true
    }
  }, [turn])

  const text = readText[lang]
  return (
    // Marked, so that Escape in one copy of this author's button can find the others.
    <div ref={box} tabIndex={-1} className={styles.follow} data-follow={handle}>
      {loaded ? (
        // Keyed: the button of one author keeps nothing of another's.
        <loaded.Control key={handle} handle={handle} takeFocus={loaded.takeFocus} />
      ) : lost !== null ? (
        <div className={styles.lost} role="status">
          <span>{text.readFailed}</span>
          <button
            type="button"
            className={styles.retry}
            aria-disabled={lost !== turn}
            onClick={() => {
              if (lost !== turn) return
              // This button goes once the chunk is here; the keyboard goes on from here.
              box.current!.focus()
              setTurn(turn + 1)
            }}
          >
            {text.retry}
          </button>
        </div>
      ) : (
        <button type="button" className={styles.button} aria-pressed={false} aria-disabled>
          {followText[lang].follow}
        </button>
      )}
    </div>
  )
}
