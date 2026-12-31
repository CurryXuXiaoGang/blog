import { useEffect, useState } from 'react'
import type Preview from './Preview'
import type { SaveState } from './saveController'
import { useWriteText } from './useWriteText'
import styles from './write.module.css'

type View = { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; Component: typeof Preview }

type Props = { state: SaveState; authUrl: string; onBack(): void }

/** What the inputs hold right now, saved or not, once the script that renders it is here. */
export default function PreviewPane({ state, authUrl, onBack }: Props) {
  const { post, fields, dirty } = state
  const [view, setView] = useState<View>({ kind: 'loading' })
  const [slow, setSlow] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const t = useWriteText()

  useEffect(() => {
    let current = true
    // Shown only past one second (design.md §6).
    const timer = setTimeout(() => setSlow(true), 1001)
    async function load() {
      try {
        const { default: Component } = await import('./Preview')
        if (current) setView({ kind: 'ready', Component })
      } catch {
        if (current) setView({ kind: 'failed' })
      }
      clearTimeout(timer)
    }
    void load()
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [attempt])

  function retry() {
    setView({ kind: 'loading' })
    setSlow(false)
    setAttempt((n) => n + 1)
  }

  // With nothing unsaved, the post holds what the inputs do, and so does its reading time.
  const saved = dirty ? null : post
  return (
    <>
      {view.kind === 'ready' ? (
        <view.Component
          fields={fields}
          language={fields.language}
          publishedAt={post?.publishedAt ?? null}
          readingMinutes={saved?.readingMinutes ?? null}
          unsaved={!saved}
          authUrl={authUrl}
        />
      ) : (
        <div role="status" className={styles.write}>
          {view.kind === 'loading' && slow && <p className={styles.text}>{t('loading')}</p>}
          {view.kind === 'failed' && (
            <div className={`${styles.card} ${styles.notice}`}>
              <p className={styles.text}>{t('previewFailed')}</p>
              <button type="button" className={styles.button} onClick={retry}>
                {t('retry')}
              </button>
            </div>
          )}
        </div>
      )}
      <button
        type="button"
        className={`${styles.button} ${styles.back} ${styles.wideOnly}`}
        onClick={onBack}
      >
        {t('backToEditing')}
      </button>
    </>
  )
}
