'use client'

import { useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react'
import type { Lang } from '@/lib/i18n/lang'
import { useI18n } from '@/lib/i18n/LanguageProvider'

type Control = ComponentType<{ handle: string; takeFocus: boolean }>

type Props = {
  handle: string
  /** Class names, handed down so that the table of them is not downloaded. */
  look: string
  lostLook: string
  retryLook: string
  /** What the server drew and wrote for one language. */
  shells: Record<Lang, { button: ReactNode; lost: ReactNode; retry: string }>
}

/**
 * Downloads what the follow button does, which then takes the place of the one the server drew.
 * Every article downloads this, so it is kept small.
 */
export default function FollowLoader({ handle, look, lostLook, retryLook, shells }: Props) {
  const shell = shells[useI18n().lang]
  const [loaded, setLoaded] = useState<[Control, boolean]>()
  const [Loaded, takeFocus] = loaded ?? []
  const [turn, setTurn] = useState(0)
  /** The turn whose download failed; none yet while negative. */
  const [lost, setLost] = useState(-1)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    // What is shown now is about to be replaced, and takes the keyboard's place with it.
    const held = () => !!box.current?.contains(document.activeElement)
    import('./FollowControl')
      .then((chunk) => setLoaded([chunk.default, held()]))
      .catch(() => {
        if (held()) box.current!.focus()
        setLost(turn)
      })
  }, [turn])

  return (
    // Marked, so that Escape in one copy of this author's button can find the others.
    <div ref={box} tabIndex={-1} className={look} data-follow={handle}>
      {Loaded ? (
        // Keyed: the button of one author keeps nothing of another's.
        <Loaded key={handle} handle={handle} takeFocus={takeFocus!} />
      ) : lost < 0 ? (
        shell.button
      ) : (
        <div className={lostLook} role="status">
          {shell.lost}
          <button
            type="button"
            className={retryLook}
            aria-disabled={lost !== turn}
            onClick={() => {
              if (lost !== turn) return
              // This button goes once the chunk is here; the keyboard goes on from here.
              box.current!.focus()
              setTurn(turn + 1)
            }}
          >
            {shell.retry}
          </button>
        </div>
      )}
    </div>
  )
}
