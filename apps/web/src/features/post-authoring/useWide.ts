import { useSyncExternalStore } from 'react'

/** The same width as in write.module.css. */
const WIDE = '(min-width: 1024px)'

const query = () => (typeof window.matchMedia === 'function' ? window.matchMedia(WIDE) : null)

function subscribe(onChange: () => void) {
  const list = query()
  list?.addEventListener('change', onChange)
  return () => list?.removeEventListener('change', onChange)
}

/**
 * Whether the buttons stand in a card beside the text; if not, they are in the bar at the bottom
 * and below the text. By script, so that the order for the keyboard is the one on the screen.
 */
export function useWide(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => query()?.matches ?? true,
    () => true,
  )
}
