'use client'

import {
  useEffect,
  useId,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from 'react'
import { flushSync } from 'react-dom'
import { CONTENT_LANG } from '@/lib/i18n/lang'
import { cleanLine } from './cleanText'
import type { WriteKey } from './messages'
import { tagKey } from './tagKey'
import { useWriteText } from './useWriteText'
import styles from './write.module.css'

// The limits of the API (design D3); a length is in code points.
const MOST_TAGS = 5
const LONGEST_TAG = 30
const MOST_OFFERED = 10
const SEPARATORS = /[,，、]/

type Props = {
  value: string[]
  /** The tags used so far; null when they could not be read. */
  used: string[] | null
  readOnly: boolean
  error?: string
  onEdit(tags: string[]): void
}

/** What happened to an addition or a removal, worded when rendered so it follows the language. */
type Said = { key: WriteKey; values?: Record<string, string | number> }

/** A press on these buttons leaves the focus, and so what is typed, where it is. */
const keepFocus = (event: PointerEvent) => event.preventDefault()

/** The tags of the post: typed or picked, each removed by itself. */
export default function TagField({ value, used, readOnly, error, onEdit }: Props) {
  const id = useId()
  const t = useWriteText()
  /** Typed and not added yet. */
  const [text, setText] = useState('')
  const [said, setSaid] = useState<Said[]>([])
  const composing = useRef(false)
  const area = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)

  /** Adds each name. Returns those refused, which stay in the input, and says why. */
  function add(names: string[]) {
    const tags = [...value]
    const refused: string[] = []
    const notes: Said[] = []
    for (const given of names) {
      const typed = cleanLine(given).replace(/\s+/g, ' ').trim()
      const key = tagKey(typed)
      if (!key) continue
      const name = used?.find((tag) => tagKey(tag) === key) ?? typed
      let reason: Said | undefined
      if (tags.some((tag) => tagKey(tag) === key)) reason = { key: 'tagDuplicate' }
      else if ([...name].length > LONGEST_TAG) {
        reason = { key: 'tagTooLong', values: { n: LONGEST_TAG } }
      } else if (tags.length >= MOST_TAGS) reason = { key: 'tagLimit', values: { n: MOST_TAGS } }
      if (reason) {
        refused.push(typed)
        notes.push(reason)
      } else {
        tags.push(name)
        notes.push({ key: 'tagAdded', values: { name } })
      }
    }
    if (tags.length > value.length) onEdit(tags)
    setSaid(notes)
    return refused.join(t('listSeparator'))
  }

  const addTyped = (typed: string) => setText(add(typed.split(SEPARATORS)))

  function commit() {
    if (!readOnly && text) addTyped(text)
  }

  // A tap on a button does not move the focus on an iPhone, so no blur tells that the author left.
  useEffect(() => {
    function clicked(event: Event) {
      if (document.activeElement !== input.current) return
      if (area.current!.contains(event.target as Node)) return
      // Before the click reaches what was clicked: publishing has to see the tag.
      flushSync(commit)
    }
    document.addEventListener('click', clicked, true)
    return () => document.removeEventListener('click', clicked, true)
  })

  function left(event: FocusEvent) {
    // Not every browser reports the end of composing when the input loses focus.
    composing.current = false
    if (event.currentTarget.contains(event.relatedTarget)) return
    // The window lost the focus, not the tag area: the input still has it.
    if (document.activeElement === event.target) return
    commit()
  }

  function pressed(event: KeyboardEvent) {
    // The Enter that picks letters in an input method is not for the page (design D15).
    if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.keyCode === 229) return
    event.preventDefault()
    commit()
  }

  function typed(value: string) {
    setSaid([])
    // Some phone keyboards report no key for a comma, so the value tells.
    if (!composing.current && SEPARATORS.test(value)) addTyped(value)
    else setText(value)
  }

  /** The button goes away with what it did; the focus of a keyboard user goes to the input. */
  function keepPlace(event: MouseEvent) {
    if (document.activeElement === event.currentTarget) input.current!.focus()
  }

  function remove(name: string, event: MouseEvent) {
    keepPlace(event)
    onEdit(value.filter((tag) => tag !== name))
    setSaid([{ key: 'tagRemoved', values: { name } }])
  }

  function pick(name: string, event: MouseEvent) {
    keepPlace(event)
    // What was typed only narrowed the list, unless the pick is refused.
    if (!add([name])) setText('')
  }

  const taken = new Set(value.map(tagKey))
  const wanted = tagKey(text)
  const offered = (used ?? [])
    .filter((tag) => !taken.has(tagKey(tag)) && tagKey(tag).includes(wanted))
    .slice(0, MOST_OFFERED)

  return (
    <div ref={area} className={`${styles.field} ${styles.tagField}`} onBlur={left}>
      <label className={styles.label} htmlFor={id}>
        {t('fieldTags')}
      </label>
      {value.length > 0 && (
        <ul className={`${styles.list} ${styles.choices}`}>
          {value.map((tag) => (
            <li key={tag} className={styles.tagItem}>
              <button
                type="button"
                className={`${styles.button} ${styles.tag}`}
                aria-label={t('removeTag', { name: tag })}
                disabled={readOnly}
                onPointerDown={keepFocus}
                onClick={(event) => remove(tag, event)}
              >
                <span lang={CONTENT_LANG}>{tag}</span>
                <span aria-hidden="true">×</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className={styles.tagEntry}>
        <input
          ref={input}
          id={id}
          className={styles.input}
          type="text"
          value={text}
          readOnly={readOnly}
          lang={CONTENT_LANG}
          autoComplete="off"
          enterKeyHint="enter"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(event) => typed(event.currentTarget.value)}
          onKeyDown={pressed}
          onCompositionStart={() => {
            composing.current = true
          }}
          onCompositionEnd={(event) => {
            composing.current = false
            typed(event.currentTarget.value)
          }}
        />
        <button type="button" className={styles.button} disabled={readOnly} onClick={commit}>
          {t('addTag')}
        </button>
      </div>
      {error && (
        <p id={`${id}-error`} className={`${styles.hint} ${styles.error}`}>
          {error}
        </p>
      )}
      {/*
        Always there, so that screen readers notice when it says something. Not a second `status`:
        that role on this page is how the saving is found.
      */}
      <div aria-live="polite">
        {said.map(({ key, values }, i) => (
          <p key={i} className={styles.hint}>
            {t(key, values)}
          </p>
        ))}
      </div>
      {used === null && <p className={styles.hint}>{t('usedTagsFailed')}</p>}
      {offered.length > 0 && (
        <div
          role="group"
          aria-labelledby={`${id}-used`}
          className={`${styles.field} ${styles.tagField}`}
        >
          <p id={`${id}-used`} className={styles.hint}>
            {t('usedTags')}
          </p>
          <div className={styles.choices}>
            {offered.map((tag) => (
              <button
                key={tag}
                type="button"
                className={`${styles.button} ${styles.tag}`}
                lang={CONTENT_LANG}
                disabled={readOnly}
                onPointerDown={keepFocus}
                onClick={(event) => pick(tag, event)}
              >
                {tag}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
