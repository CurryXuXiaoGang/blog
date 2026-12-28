import { useSyncExternalStore } from 'react'

function subscribe(onChange: () => void) {
  const { visualViewport } = window
  visualViewport?.addEventListener('resize', onChange)
  visualViewport?.addEventListener('scroll', onChange)
  return () => {
    visualViewport?.removeEventListener('resize', onChange)
    visualViewport?.removeEventListener('scroll', onChange)
  }
}

function read(): number {
  const { innerHeight, visualViewport } = window
  if (!visualViewport) return 0
  return Math.max(0, innerHeight - visualViewport.height - visualViewport.offsetTop)
}

/**
 * How much of the window's lower end the on-screen keyboard covers. On iPhones it lies over the
 * page; where the page itself becomes shorter (`interactive-widget`), this stays 0.
 */
export function useKeyboardInset(): number {
  return useSyncExternalStore(subscribe, read, () => 0)
}
