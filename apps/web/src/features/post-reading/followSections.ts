/** How far below the top of the screen a heading may still be when its section is being read. */
const READING_LINE = 96

/** Scrolls only the box: `scrollIntoView` would take the page along. */
function keepInBox(link: HTMLElement) {
  const box = link.closest('[data-toc-scroll]')
  const item = link.parentElement!.getBoundingClientRect()
  // No height: this copy is hidden or closed.
  if (!box || !item.height) return
  // The keyboard is on an item, and reaching it may be what scrolled the page: it stays in sight.
  if (box.querySelector('a:focus-visible')) return
  // The title row stays at the top of the box, over the list.
  const top = box.querySelector('summary')!.getBoundingClientRect().bottom
  const { bottom } = box.getBoundingClientRect()
  if (item.top >= top && item.bottom <= bottom) return
  // To the middle, so that what comes before and after shows too.
  box.scrollTop += (item.top + item.bottom - top - bottom) / 2
}

/** Whether the page is scrolled as far as it goes; a page that fits the screen is too. */
const atEnd = () => document.documentElement.scrollHeight - innerHeight - scrollY <= 1

/** Whether the page stands where a link to this heading takes it. */
function isAt(heading: HTMLElement) {
  const { top } = heading.getBoundingClientRect()
  return Math.abs(top) <= 1 || (top > 0 && atEnd())
}

/** Marks the section being read in every copy of the contents, until the returned function runs. */
export function followSections(): () => void {
  /** The headings in reading order, each with its links. */
  const sections = new Map<HTMLElement, HTMLElement[]>()
  for (const link of document.querySelectorAll<HTMLAnchorElement>('[data-toc] a[href^="#"]')) {
    const heading = document.getElementById(decodeURIComponent(link.getAttribute('href')!.slice(1)))
    if (heading) sections.set(heading, [...(sections.get(heading) ?? []), link])
  }

  const box = document.querySelector('[data-toc-scroll]')

  let current: HTMLElement | undefined
  /** The section whose item was pressed, until the reader scrolls away from it. */
  let asked: HTMLElement | undefined
  let scrolled = false
  let frame = 0
  /** Set when an item may have appeared out of sight without becoming another one. */
  let reveal = true

  const linksOf = (heading?: HTMLElement) => (heading && sections.get(heading)) ?? []

  function mark() {
    frame = 0
    // The jump to it is a scroll too, but ends there; another size of the window may move the page.
    if (asked && scrolled && !reveal && !isAt(asked)) asked = undefined
    scrolled = false
    let reached = asked
    if (!asked) {
      // At the end of the page the last ones may still be below the line.
      const all = scrollY > 0 && atEnd()
      for (const heading of sections.keys()) {
        if (!all && heading.getBoundingClientRect().top >= READING_LINE) break
        reached = heading
      }
    }
    if (reached !== current) {
      reveal = true
      for (const link of linksOf(current)) link.removeAttribute('aria-current')
      for (const link of linksOf(reached)) link.setAttribute('aria-current', 'location')
      // Back before the first section: the contents start from their first item again.
      if (!reached && box && !box.querySelector('a:focus-visible')) box.scrollTop = 0
    }
    current = reached
    if (reveal) {
      // Only then may the box keep the wheel to itself: else the page would not move under it.
      box?.toggleAttribute('data-overflowing', box.scrollHeight > box.clientHeight)
      linksOf(current).forEach(keepInBox)
    }
    reveal = false
  }

  const schedule = () => {
    frame ||= requestAnimationFrame(mark)
  }
  const onScroll = () => {
    scrolled = true
    schedule()
  }
  const scheduleReveal = () => {
    reveal = true
    schedule()
  }
  const onClick = (event: MouseEvent) => {
    // These open the link somewhere else.
    if (event.ctrlKey || event.metaKey || event.shiftKey) return
    const link = (event.target as Element).closest('a')
    for (const [heading, links] of sections) {
      if (!link || !links.includes(link)) continue
      asked = heading
      schedule()
    }
  }

  const listening = new AbortController()
  const { signal } = listening
  addEventListener('scroll', onScroll, { passive: true, signal })
  addEventListener('resize', scheduleReveal, { signal })
  document.addEventListener('click', onClick, { signal })
  // Opening the contents; the event does not bubble.
  document.addEventListener('toggle', scheduleReveal, { capture: true, signal })
  // The page may have been opened at a section.
  mark()

  return () => {
    listening.abort()
    cancelAnimationFrame(frame)
    box?.removeAttribute('data-overflowing')
  }
}
