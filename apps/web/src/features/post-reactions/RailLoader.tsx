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
  sharing: Parameters<typeof import('./ShareAction').default>[0]
}

/** What arrives later; no like buttons where likes are switched off. */
type Parts = [
  typeof import('./ReactionButtons').default | undefined,
  typeof import('./ShareAction').default,
]

/**
 * Downloads what the buttons do, which then takes the place of the ones the server drew. Every
 * article downloads this, so it is kept small.
 */
export default function RailLoader({ look, slug, likes, shells, icons, sharing }: Props) {
  const shell = shells[useI18n().lang]
  const [parts, setParts] = useState<Parts>()
  const [Buttons, Share] = parts ?? []
  const [turn, setTurn] = useState(0)
  /** The turn whose download failed; none yet while negative. */
  const [lost, setLost] = useState(-1)
  /** Whether its notice shows, once there is one. */
  const [shown, setShown] = useState(true)
  const rail = useRef<HTMLDivElement>(null)
  const held = useRef<string>(undefined)

  /** Without a name, the first button of the rail. */
  const focus = (action?: string) =>
    rail
      .current!.querySelector<HTMLElement>(action ? `[data-action=${action}]` : '[data-action]')
      ?.focus()

  // Nothing to undo on the way out: React ignores what arrives for a rail that is gone.
  useEffect(() => {
    Promise.all([
      // Two files, and the first only where likes are on (design D15).
      likes === null ? undefined : import('./ReactionButtons'),
      import('./ShareAction'),
    ])
      .then(([buttons, share]) => {
        const arrived: Parts = [buttons?.default, share.default]
        held.current = (document.activeElement as HTMLElement).dataset['action']
        setParts(arrived)
      })
      .catch(() => setLost(turn))
  }, [likes, turn])
  // The focused button was replaced: the keyboard stays on the one that took its place.
  useLayoutEffect(() => {
    if (held.current) focus(held.current)
  }, [parts])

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
        (Buttons ? <Buttons slug={slug} likes={likes} icons={icons} /> : shell.actions)}
      {!parts && (
        <RailNotice
          open={lost >= 0 && shown}
          close={shell.close}
          onClose={() => {
            focus()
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
                  focus()
                  setTurn(turn + 1)
                }}
              >
                {shell.retry}
              </button>
            </>
          )}
        </RailNotice>
      )}
      {Share ? <Share {...sharing} /> : shell.share}
    </div>
  )
}
