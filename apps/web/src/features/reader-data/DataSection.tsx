'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { Notice } from '@/features/post-reactions'
import { useAccountEntry } from '@/lib/account/AccountEntryProvider'
import { eraseMyData, exportMyData, type ReaderExport } from '@/lib/api-client'
import { useI18n } from '@/lib/i18n/LanguageProvider'
import { callReader, type ReaderFailure } from '@/lib/reader-api'
import styles from './data.module.css'
import { dataText, type DataKey } from './messages'

type Progress = 'idle' | 'busy' | 'done' | ReaderFailure

const failureOf = (progress: Progress) => (typeof progress === 'object' ? progress : null)

function saveFile(data: ReaderExport): void {
  const json = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(json)
  link.download = 'blog-data.json'
  link.click()
  // Not at once: the browser may still be reading it.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
}

type Props = {
  /** Following is switched on, so what is kept includes whom the reader follows. */
  follows?: boolean
  onErased(): void
  /** Nobody is signed in any more. The page says so, for everything on it. */
  onSignedOut(): void
}

/** The reader takes along or erases what the blog keeps about them. */
export default function DataSection({ follows, onErased, onSignedOut }: Props) {
  const { authUrl } = useAccountEntry()
  const { lang } = useI18n()
  const t = (key: DataKey) => dataText(lang, key)
  const named = (key: 'about' | 'eraseMeans' | 'erased') => t(follows ? `${key}Follows` : key)
  const id = useId()
  const [exporting, setExporting] = useState<Progress>('idle')
  const [erasing, setErasing] = useState<Progress>('idle')
  const [asking, setAsking] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const exportButton = useRef<HTMLButtonElement>(null)
  const eraseButton = useRef<HTMLButtonElement>(null)
  const confirmButton = useRef<HTMLButtonElement>(null)
  const question = useRef<HTMLDivElement>(null)
  // Set by a click that takes away the button it was on.
  const focusNext = useRef<typeof question | typeof eraseButton | null>(null)

  useEffect(() => {
    focusNext.current?.current?.focus()
    focusNext.current = null
  }, [asking])

  const exportFailure = failureOf(exporting)
  const eraseFailure = failureOf(erasing)
  const mustWait = exportFailure?.kind === 'rate_limited'

  async function exportData(): Promise<void> {
    if (exporting === 'busy' || mustWait) return
    setExporting('busy')
    const answer = await callReader(authUrl, exportMyData)
    if (!answer.ok) {
      if (answer.failure.kind === 'login_required') return onSignedOut()
      setExporting(answer.failure)
      return
    }
    saveFile(answer.data)
    setExporting('done')
  }

  function ask(open: boolean): void {
    if (erasing === 'busy') return
    setErasing('idle')
    focusNext.current = open ? question : eraseButton
    setAsking(open)
  }

  async function erase(): Promise<void> {
    if (erasing === 'busy') return
    setErasing('busy')
    const answer = await callReader(authUrl, eraseMyData)
    if (!answer.ok) {
      if (answer.failure.kind === 'login_required') return onSignedOut()
      setErasing(answer.failure)
      return
    }
    heading.current?.focus()
    setErasing('done')
    setAsking(false)
    onErased()
  }

  return (
    <section className={styles.section} aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} ref={heading} tabIndex={-1} className={styles.sectionTitle}>
        {t('myData')}
      </h2>
      <p className={styles.text}>{named('about')}</p>
      <div className={styles.buttons}>
        <button
          type="button"
          ref={exportButton}
          className={styles.button}
          aria-disabled={exporting === 'busy' || mustWait}
          aria-describedby={`${id}-export`}
          onClick={() => void exportData()}
        >
          {t('exportData')}
        </button>
        {!asking && (
          <button
            type="button"
            ref={eraseButton}
            className={`${styles.button} ${styles.danger}`}
            onClick={() => ask(true)}
          >
            {t('eraseData')}
          </button>
        )}
      </div>
      <div id={`${id}-export`} className={styles.notice} role="status">
        {exporting === 'busy' && t('exporting')}
        {exporting === 'done' && t('exported')}
        {exportFailure && (
          <Notice
            failure={exportFailure}
            authUrl={authUrl}
            other={t('exportFailed')}
            tooOften={(wait) => t('exportTooOften').replace('{wait}', wait)}
            onRetry={() => {
              // The retry button is about to go.
              exportButton.current?.focus()
              void exportData()
            }}
            onExpire={() => setExporting('idle')}
          />
        )}
      </div>
      {asking && (
        <div
          ref={question}
          tabIndex={-1}
          className={styles.confirm}
          role="group"
          aria-labelledby={`${id}-question`}
          aria-describedby={`${id}-means`}
        >
          <p id={`${id}-question`} className={styles.question}>
            {t('eraseQuestion')}
          </p>
          <p id={`${id}-means`} className={styles.text}>
            {named('eraseMeans')}
          </p>
          <div className={styles.buttons}>
            <button
              type="button"
              ref={confirmButton}
              className={`${styles.button} ${styles.danger}`}
              aria-disabled={erasing === 'busy'}
              onClick={() => void erase()}
            >
              {t('confirmErase')}
            </button>
            <button
              type="button"
              className={styles.button}
              aria-disabled={erasing === 'busy'}
              onClick={() => ask(false)}
            >
              {t('cancel')}
            </button>
          </div>
        </div>
      )}
      <div className={styles.notice} role="status">
        {erasing === 'busy' && t('erasing')}
        {erasing === 'done' && named('erased')}
        {eraseFailure && (
          <Notice
            failure={eraseFailure}
            authUrl={authUrl}
            // Without an answer it may have been done all the same; doing it again is no harm.
            other={t(eraseFailure.kind === 'network' ? 'eraseUnknown' : 'eraseFailed')}
            onRetry={() => {
              // The retry button is about to go.
              confirmButton.current?.focus()
              void erase()
            }}
            onExpire={() => setErasing('idle')}
          />
        )}
      </div>
    </section>
  )
}
