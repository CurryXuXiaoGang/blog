'use client'

import {
  useId,
  useRef,
  type ClipboardEvent,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from 'react'
import { htmlLang, type Lang } from '@/lib/i18n/lang'
import { cleanBody, cleanLine } from './cleanText'
import { useWriteText } from './useWriteText'
import styles from './write.module.css'

type Input = HTMLInputElement | HTMLTextAreaElement

type Props = {
  label: string
  value: string
  /** The post's, which what is written here is marked with; unknown counts as Chinese. */
  language?: Lang
  /** `summary` is one line of text shown over several; only `body` keeps line breaks. */
  kind: 'title' | 'summary' | 'slug' | 'body'
  /** The most characters a save accepts. */
  limit: number
  error?: string
  hint?: string
  readOnly?: boolean
  /** The textarea of the body, where images are put in. */
  inputRef?: Ref<HTMLTextAreaElement>
  /** Stands between the label and the body. */
  tools?: ReactNode
  onEdit(value: string): void
  onComposing(on: boolean): void
}

/** A labelled input that never holds what a save would refuse, except while composing. */
export default function Field(props: Props) {
  const {
    label,
    value,
    language,
    kind,
    limit,
    hint,
    readOnly,
    inputRef,
    tools,
    onEdit,
    onComposing,
  } = props
  const id = useId()
  const t = useWriteText()
  const composing = useRef(false)
  const clean = kind === 'body' ? cleanBody : cleanLine

  // Code points, as the API counts: an emoji is one.
  const length = [...value].length
  const tooLong = kind === 'body' ? 'overBodyLimit' : 'overLimit'
  const error = length > limit ? t(tooLong, { n: length, m: limit }) : props.error

  function take(input: Input) {
    const typed = input.value
    const kept = clean(typed)
    if (!composing.current && kept !== typed) {
      const caret = (at: number | null) => clean(typed.slice(0, at ?? typed.length)).length
      const [start, end] = [caret(input.selectionStart), caret(input.selectionEnd)]
      input.value = kept
      input.setSelectionRange(start, end)
    }
    onEdit(input.value)
  }

  function startComposing() {
    composing.current = true
    onComposing(true)
  }

  function endComposing(input: Input) {
    if (!composing.current) return
    composing.current = false
    take(input)
    onComposing(false)
  }

  function paste(event: ClipboardEvent<Input>) {
    if (readOnly) return
    const input = event.currentTarget
    const pasted = event.clipboardData.getData('text/plain')
    const kept = cleanLine(pasted)
    if (kept === pasted) return
    // Before the browser does: each drops the line breaks of a single-line input its own way.
    event.preventDefault()
    input.setRangeText(kept, input.selectionStart ?? 0, input.selectionEnd ?? 0, 'end')
    // React only learns of a change made by script from the event.
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }

  const shared = {
    id,
    value,
    readOnly,
    lang: htmlLang(language ?? 'zh'),
    'aria-invalid': error ? true : undefined,
    'aria-describedby':
      [error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(' ') || undefined,
    onChange: (event: { currentTarget: Input }) => take(event.currentTarget),
    onCompositionStart: startComposing,
    onCompositionEnd: (event: { currentTarget: Input }) => endComposing(event.currentTarget),
    // Not every browser reports the end when the input loses focus.
    onBlur: (event: { currentTarget: Input }) => endComposing(event.currentTarget),
  }

  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={id}>
        {label}
      </label>
      {tools}
      {kind === 'body' && (
        <textarea
          {...shared}
          ref={inputRef}
          className={`${styles.input} ${styles.body}`}
          rows={20}
        />
      )}
      {kind === 'summary' && (
        <textarea
          {...shared}
          className={styles.input}
          rows={3}
          onPaste={paste}
          onKeyDown={(event: KeyboardEvent) => {
            if (event.key === 'Enter' && !composing.current) event.preventDefault()
          }}
        />
      )}
      {kind === 'title' && (
        <input {...shared} className={styles.input} type="text" onPaste={paste} />
      )}
      {kind === 'slug' && (
        <input
          {...shared}
          className={styles.input}
          type="text"
          autoCapitalize="none"
          spellCheck={false}
          onPaste={paste}
        />
      )}
      {error && (
        <p id={`${id}-error`} className={`${styles.hint} ${styles.error}`}>
          {error}
        </p>
      )}
      {hint && (
        <p id={`${id}-hint`} className={styles.hint}>
          {hint}
        </p>
      )}
    </div>
  )
}
