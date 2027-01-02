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

/** Marks the section being read in every copy of the contents, until the returned function runs. */
export function followSections(): () => void {
  /** The headings in reading order, each with its links. */
  const sections = new Map<HTMLElement, HTMLElement[]>()
  for (const link of document.querySelectorAll<HTMLAnchorElement>('[data-toc] a[href^="#"]')) {
    const heading = document.getElementById(decodeURIComponent(link.getAttribute('href')!.slice(1)))
    if (heading) sections.set(heading, [...(sections.get(heading) ?? []), link])
  }

  let current: HTMLElement | undefined
  let frame = 0
  /** Set when an item may have appeared out of sight without becoming another one. */
  let reveal = false

  const linksOf = (heading?: HTMLElement) => (heading && sections.get(heading)) ?? []

  function mark() {
    frame = 0
    let reached: HTMLElement | undefined
    for (const heading of sections.keys()) {
      if (heading.getBoundingClientRect().top >= READING_LINE) break
      reached = heading
    }
    if (reached !== current) {
      reveal = true
      for (const link of linksOf(current)) link.removeAttribute('aria-current')
      for (const link of linksOf(reached)) link.setAttribute('aria-current', 'location')
    }
    current = reached
    if (reveal) linksOf(current).forEach(keepInBox)
    reveal = false
  }

  const schedule = () => {
    frame ||= requestAnimationFrame(mark)
  }
  const scheduleReveal = () => {
    reveal = true
    schedule()
  }

  const listening = new AbortController()
  const { signal } = listening
  addEventListener('scroll', schedule, { passive: true, signal })
  addEventListener('resize', scheduleReveal, { signal })
  // Opening the contents; the event does not bubble.
  document.addEventListener('toggle', scheduleReveal, { capture: true, signal })
  // The page may have been opened at a section.
  mark()

  return () => {
    listening.abort()
    cancelAnimationFrame(frame)
  }
}
