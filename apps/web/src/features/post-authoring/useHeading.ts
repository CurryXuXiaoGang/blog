'use client'

import { useEffect, useMemo, useReducer, useRef, type RefObject } from 'react'

/** What had the focus is gone, hidden or disabled: the keyboard would start all over. */
function focusLost(): boolean {
  const active = document.activeElement
  return (
    !active ||
    active === document.body ||
    active.matches(':disabled') ||
    !!active.closest('[hidden]')
  )
}

/** Without scrolling: the author stays at what they were reading. */
export function focusHeading(heading: HTMLElement | null | undefined, onlyIfLost = false) {
  if (!heading || (onlyIfLost && !focusLost())) return
  heading.tabIndex = -1
  heading.focus({ preventScroll: true })
}

export type Heading = {
  /** At once: the button that was used is about to go. */
  focus(): void
  /** After the next render, unless something else has the focus by then. */
  rescue(): void
}

/** The title of the page, where the keyboard goes on once the button it was on is gone. */
export function useHeading(): [RefObject<HTMLHeadingElement | null>, Heading] {
  const ref = useRef<HTMLHeadingElement>(null)
  const [asked, rescue] = useReducer((n: number) => n + 1, 0)
  useEffect(() => {
    if (asked) focusHeading(ref.current, true)
  }, [asked])
  const heading = useMemo(() => ({ focus: () => focusHeading(ref.current), rescue }), [])
  return [ref, heading]
}
