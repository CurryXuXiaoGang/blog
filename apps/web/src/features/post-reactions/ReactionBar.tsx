'use client'

import { useEffect, useRef, useState } from 'react'
import { getPostLikes } from '@/lib/api-client'
import { useI18n } from '@/lib/i18n/LanguageProvider'
import styles from './reactions.module.css'
import { readText } from './readMessages'
import { useRestored } from './useRestored'

/**
 * null when there is nothing to show: likes are switched off, or the post is gone. `on`: whether
 * the last answer showed them switched on. Without that a failure is not told, because the reader
 * may be missing nothing.
 */
async function read(slug: string, on: { current: boolean }) {
  const { data, response } = await getPostLikes({
    path: { slug },
    signal: AbortSignal.timeout(10_000),
  })
  if (data) on.current = true
  else if (response?.status === 404) on.current = false
  if (!on.current) return null
  if (!data) return {}
  try {
    const { default: Buttons } = await import('./ReactionButtons')
    return { likes: data.likes, Buttons }
  } catch {
    // The chunk did not arrive.
    return {}
  }
}

/**
 * The part of the like and favorite buttons that every article downloads: it reads the likes, and
 * only then fetches the buttons (design D51).
 */
export default function ReactionBar({ slug }: { slug: string }) {
  const { lang } = useI18n()
  const [turn, setTurn] = useState(0)
  const [view, setView] = useState<
    (NonNullable<Awaited<ReturnType<typeof read>>> & { turn: number }) | null
  >(null)
  const on = useRef(false)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let left = false
    void read(slug, on).then((found) => {
      if (!left) setView(found && { ...found, turn })
    })
    return () => {
      left = true
    }
  }, [slug, turn])
  useRestored(() => {
    // The buttons shown are those of whoever was signed in before.
    setView(null)
    setTurn((n) => n + 1)
  })

  if (!view) return null
  const { Buttons, likes } = view
  const text = readText[lang]
  return (
    <div ref={box} tabIndex={-1} className={styles.bar}>
      {Buttons ? (
        <Buttons key={view.turn} slug={slug} likes={likes} />
      ) : (
        <div className={styles.notice} role="status">
          <span>{text.readFailed}</span>
          <button
            type="button"
            className={styles.button}
            aria-disabled={view.turn !== turn}
            onClick={() => {
              if (view.turn !== turn) return
              // The button goes once the likes are read; the keyboard goes on from here.
              box.current?.focus()
              setTurn(turn + 1)
            }}
          >
            {text.retry}
          </button>
        </div>
      )}
    </div>
  )
}
