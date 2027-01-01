'use client'

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type RefObject,
} from 'react'
import { flushSync } from 'react-dom'
import { CATEGORIES, categoryOf, type Category } from '@/lib/categories'
import { categoryLabel } from '@/lib/category-labels'
import { CONTENT_LANG } from '@/lib/i18n/lang'
import { useI18n } from '@/lib/i18n/LanguageProvider'
import { cleanLine } from './cleanText'
import type { WriteKey } from './messages'
import { cleanTag, tagKey } from './tagKey'
import { useWriteText } from './useWriteText'
import styles from './write.module.css'

// The limits of the API (design D3); a length is in code points.
const MOST_TAGS = 5
const LONGEST_TAG = 30
const MOST_OFFERED = 10
const SEPARATORS = /[,，、]/

type Props = {
  value: string[]
  /** The tags as they are now: two changes can come before the next render. */
  current(): string[]
  /** The tags used so far; null when they could not be read. */
  used: string[] | null
  readOnly: boolean
  error?: string
  onEdit(tags: string[]): void
  /** Told whether what is typed and not added yet would add a tag. */
  onPending(addable: boolean): void
  /** Says whether there is anything typed that leaving would lose. */
  pendingRef: RefObject<() => boolean>
}

/** What happened to an addition or a removal, worded when rendered so it follows the language. */
type Said = { key: WriteKey; values?: Record<string, string | number> }

/** A press on these buttons leaves the focus, and so what is typed, where it is. */
const keepFocus = (event: PointerEvent) => event.preventDefault()

/**
 * A confirmation is open: it says what was there when it was asked for, so nothing is added under
 * it. On an iPhone it is the dialog that takes the focus from the input, after the tap.
 */
const confirming = () => document.querySelector('dialog[open]') !== null

/** Which of `names` can follow the tags `before`, and why the others cannot. */
function sort(names: string[], before: string[], used: string[] | null) {
  const tags = [...before]
  const refused: string[] = []
  const notes: Said[] = []
  for (const given of names) {
    const typed = cleanTag(cleanLine(given))
    const key = tagKey(typed)
    if (!key) continue
    const name = categoryOf(typed) ?? used?.find((tag) => tagKey(tag) === key) ?? typed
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
  return { tags, refused, notes }
}

/** What an edit put into `before` to make `after`. */
function inserted(before: string, after: string) {
  let head = 0
  while (head < before.length && before[head] === after[head]) head++
  let tail = 0
  const most = Math.min(before.length, after.length) - head
  while (tail < most && before.at(-1 - tail) === after.at(-1 - tail)) tail++
  return after.slice(head, after.length - tail)
}

/** The tags of the post: typed or picked, each removed by itself. */
export default function TagField(props: Props) {
  const { value, current, used, readOnly, error, onEdit, onPending, pendingRef } = props
  const id = useId()
  const t = useWriteText()
  const { lang } = useI18n()
  /** Typed and not added yet. */
  const [text, setText] = useState('')
  const [said, setSaid] = useState<Said[]>([])
  /** Counts the additions tried, so that the same reason is put in anew and read out again. */
  const [tries, setTries] = useState(0)
  const composing = useRef(false)
  /** What the input held when composing began. */
  const composedFrom = useRef('')
  /**
   * A composition not seen to finish: its letters may still be half typed. Unlike `composing`,
   * losing the window, a click elsewhere or going to the background leave this set.
   */
  const unfinished = useRef(false)
  /** A press outside is under way, and what it blurred waits for its end. */
  const pressing = useRef(false)
  const deferred = useRef(false)
  const area = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  /** The category button just clicked, and how far down the window it was then. */
  const held = useRef<{ button: Element; top: number } | null>(null)

  /** Adds each name. Returns those refused, which stay in the input, and says why. */
  function add(names: string[]) {
    const before = current()
    const { tags, refused, notes } = sort(names, before, used)
    if (tags.length > before.length) onEdit(tags)
    setSaid(notes)
    setTries((n) => n + 1)
    return refused.join(t('listSeparator'))
  }

  function addTyped(typed: string) {
    unfinished.current = false
    const left = add(typed.split(SEPARATORS))
    setText(left)
    return left
  }

  /** Returns what is left in the input. */
  const commit = () => (!readOnly && text ? addTyped(text) : text)

  const addable = !readOnly && sort(text.split(SEPARATORS), value, used).tags.length > value.length
  useEffect(() => onPending(addable), [addable, onPending])
  useEffect(() => {
    pendingRef.current = () => cleanTag(text) !== ''
  }, [pendingRef, text])
  useEffect(
    () => () => {
      pendingRef.current = () => false
      onPending(false)
    },
    [pendingRef, onPending],
  )

  /** The latest `commit`, for after a press. */
  const latest = useRef(commit)
  useEffect(() => {
    latest.current = commit
    const outside = (event: Event) => !area.current!.contains(event.target as Node)
    function down(event: globalThis.MouseEvent) {
      pressing.current = event.button === 0 && outside(event)
    }
    function released() {
      pressing.current = false
      // After the click, if the press makes one: that one adds for itself, before it is acted on.
      setTimeout(() => {
        if (!deferred.current) return
        deferred.current = false
        latest.current()
      })
    }
    function clicked(event: Event) {
      if (!outside(event)) return
      // Half-composed pinyin is not a tag. The end of composing may never be told, though.
      const half = composing.current
      composing.current = false
      // A tap on a button does not move the focus on an iPhone, so no blur has told of leaving.
      if (half || (!deferred.current && document.activeElement !== input.current)) return
      deferred.current = false
      // Before the click reaches what was clicked: publishing has to see the tag.
      flushSync(commit)
    }
    // Before the backup is written, which listens on the document.
    function hidden() {
      if (document.visibilityState !== 'hidden' || confirming()) return
      composing.current = false
      // Half-composed pinyin stays in the input, to be finished on coming back.
      if (!unfinished.current) commit()
    }
    document.addEventListener('mousedown', down, true)
    document.addEventListener('mouseup', released, true)
    document.addEventListener('dragstart', released, true)
    document.addEventListener('click', clicked, true)
    window.addEventListener('visibilitychange', hidden, true)
    return () => {
      document.removeEventListener('mousedown', down, true)
      document.removeEventListener('mouseup', released, true)
      document.removeEventListener('dragstart', released, true)
      document.removeEventListener('click', clicked, true)
      window.removeEventListener('visibilitychange', hidden, true)
    }
  })

  function left(event: FocusEvent) {
    // Not every browser reports the end of composing when the input loses focus.
    composing.current = false
    if (event.currentTarget.contains(event.relatedTarget) || confirming()) return
    // The window lost the focus, not the tag area: the input still has it.
    if (document.activeElement === event.target) return
    // A tag or a tip that appears during a press moves the button away from under it.
    if (pressing.current) deferred.current = true
    else commit()
  }

  function pressed(event: KeyboardEvent) {
    // The Enter that picks letters in an input method is not for the page (design D15).
    if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.keyCode === 229) return
    event.preventDefault()
    commit()
  }

  function typed(value: string, before = text) {
    setSaid([])
    // Some phone keyboards report no key for a comma, so the value tells. Only a separator that
    // has just come in: what was refused may hold some, and deleting from it adds nothing.
    if (!composing.current && SEPARATORS.test(inserted(before, value))) addTyped(value)
    else setText(value)
  }

  function composed(value: string) {
    // Told after the page was left, the end does not show that the letters were finished.
    if (composing.current) unfinished.current = false
    composing.current = false
    typed(value, composedFrom.current)
  }

  /** The button goes away with what it did; the focus of a keyboard user goes to the input. */
  function keepPlace(event: MouseEvent) {
    if (document.activeElement === event.currentTarget) input.current!.focus()
  }

  function remove(name: string, event: MouseEvent) {
    keepPlace(event)
    onEdit(current().filter((tag) => tag !== name))
    setSaid([{ key: 'tagRemoved', values: { name } }])
  }

  function pick(name: string, event: MouseEvent) {
    keepPlace(event)
    // What was typed only narrowed the list, unless the pick is refused.
    if (!add([name])) setText('')
  }

  // What the click put above the tags must not move the button from under the next tap.
  useLayoutEffect(() => {
    if (!held.current) return
    const { button, top } = held.current
    held.current = null
    const moved = button.getBoundingClientRect().top - top
    if (Math.abs(moved) >= 0.5) window.scrollBy({ top: moved, behavior: 'instant' })
  })

  function toggle(category: Category, button: Element) {
    held.current = { button, top: button.getBoundingClientRect().top }
    const key = tagKey(category)
    const before = current()
    const kept = before.filter((tag) => tagKey(tag) !== key)
    if (kept.length < before.length) {
      onEdit(kept)
      setSaid([{ key: 'tagRemoved', values: { name: category } }])
    } else if (add([category])) return
    // The same word typed would only add it again on leaving. It goes, composed or not.
    if (tagKey(text) !== key) return
    composing.current = false
    unfinished.current = false
    setText('')
  }

  /** A category is named in the interface's language; any other tag is said as it is. */
  function worded(values: Said['values']) {
    const category = categoryOf(String(values?.name ?? ''))
    return category ? { ...values, name: categoryLabel(lang, category) } : values
  }

  const others = value.filter((tag) => !categoryOf(tag))
  const taken = new Set(value.map(tagKey))
  const wanted = tagKey(text)
  const offered = (used ?? [])
    .filter((tag) => !categoryOf(tag) && !taken.has(tagKey(tag)) && tagKey(tag).includes(wanted))
    .slice(0, MOST_OFFERED)

  return (
    <div ref={area} className={`${styles.field} ${styles.tagField}`} onBlur={left}>
      <div>
        <label className={styles.label} htmlFor={id}>
          {t('fieldTags')}
        </label>
        {/* Beside the label, not in it: the input is still called by the name alone. */}
        <span className={styles.label}>{t('tagAtMost', { n: MOST_TAGS })}</span>
      </div>
      <div role="group" aria-label={t('tagCategories')} className={styles.choices}>
        {CATEGORIES.map((category) => (
          <button
            key={category}
            type="button"
            className={`${styles.button} ${styles.tag} ${styles.category}`}
            aria-pressed={taken.has(tagKey(category))}
            disabled={readOnly}
            onPointerDown={keepFocus}
            onClick={(event) => toggle(category, event.currentTarget)}
            data-name={categoryLabel(lang, category)}
          >
            {categoryLabel(lang, category)}
          </button>
        ))}
      </div>
      {others.length > 0 && (
        <ul className={`${styles.list} ${styles.choices}`}>
          {others.map((tag) => (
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
          placeholder={t('tagPlaceholder')}
          enterKeyHint="enter"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(event) => typed(event.currentTarget.value)}
          onKeyDown={pressed}
          onCompositionStart={() => {
            composing.current = true
            composedFrom.current = text
            unfinished.current = true
          }}
          onCompositionEnd={(event) => composed(event.currentTarget.value)}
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
          <p key={`${tries}-${i}`} className={styles.hint}>
            {t(key, worded(values))}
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
                <span aria-hidden="true">+</span>
                {tag}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
