'use client'

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { Lang } from '@/lib/i18n/lang'
import { useI18n } from '@/lib/i18n/LanguageProvider'
import styles from './notice.module.css'
import type { RailIcons } from './RailButton'
import RailNotice from './RailNotice'

/** What the server drew and wrote for one language; `rail` names the group. */
type Shell = {
  rail: string
  readFailed: ReactNode
  retry: string
  close: string
  actions: ReactNode
  share: ReactNode
}

type Props = {
  /** The class of the rail, handed down with what the server drew. */
  look: string
  slug: string
  likes: number | null
  shells: Record<Lang, Shell>
  icons: RailIcons
}

/**
 * Downloads what the buttons do, which then takes the place of the ones the server drew. Every
 * article downloads this, so it is kept small.
 */
export default function RailLoader({ look, slug, likes, shells, icons }: Props) {
  const shell = shells[useI18n().lang]
  const [Buttons, setButtons] = useState<typeof import('./ReactionButtons').default | null>(null)
  const [turn, setTurn] = useState(0)
  /** The turn whose download failed; none yet while negative. */
  const [lost, setLost] = useState(-1)
  /** Whether its notice shows, once there is one. */
  const [shown, setShown] = useState(true)
  const rail = useRef<HTMLDivElement>(null)
  const held = useRef<string>(undefined)

  const focus = (action: string) =>
    rail.current!.querySelector<HTMLElement>(`[data-action=${action}]`)?.focus()

  // Nothing to undo on the way out: React ignores what arrives for a rail that is gone.
  useEffect(() => {
    if (likes === null) return
    import('./ReactionButtons')
      .then(({ default: arrived }) => {
        held.current = (document.activeElement as HTMLElement).dataset['action']
        setButtons(() => arrived)
      })
      .catch(() => setLost(turn))
  }, [likes, turn])
  // The focused button was replaced: the keyboard stays on the one that took its place.
  useLayoutEffect(() => {
    if (held.current) focus(held.current)
  }, [Buttons])

  return (
    <div
      ref={rail}
      className={look}
      role="group"
      aria-label={shell.rail}
      // A click on a button shows the closed notice again. In the capture phase, so that the
      // close button, which runs after it, has the last word.
      onClickCapture={() => setShown(true)}
    >
      {likes !== null &&
        (Buttons ? (
          <Buttons slug={slug} likes={likes} icons={icons} />
        ) : (
          <>
            {shell.actions}
            <RailNotice
              open={lost >= 0 && shown}
              close={shell.close}
              onClose={() => {
                focus('like')
                setShown(false)
              }}
            >
              {lost >= 0 && (
                <>
                  {shell.readFailed}
                  <button
                    type="button"
                    className={styles.tipButton}
                    aria-disabled={lost !== turn}
                    onClick={() => {
                      if (lost !== turn) return
                      // The button goes once the script is here; the keyboard goes on from here.
                      focus('like')
                      setTurn(turn + 1)
                    }}
                  >
                    {shell.retry}
                  </button>
                </>
              )}
            </RailNotice>
          </>
        ))}
      {shell.share}
    </div>
  )
}
