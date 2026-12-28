import { useEffect, useRef, type ReactNode } from 'react'
import { useKeyboardInset } from './useKeyboardInset'
import styles from './write.module.css'

/** The bar at the bottom of a narrow screen, above the on-screen keyboard (design D12). */
export default function Dock({ children }: { children: ReactNode }) {
  const inset = useKeyboardInset()
  const ref = useRef<HTMLDivElement>(null)

  // The end of the page, which is the site's footer, and whatever gets the focus have to come
  // clear of the bar. Its height changes with what it says; hidden, it has none.
  useEffect(() => {
    const dock = ref.current!
    const { body, documentElement: root } = document
    function makeRoom() {
      const height = dock.offsetHeight
      body.style.paddingBottom = `${height}px`
      // A little more, above and below: browsers bring the caret into view, which is less high
      // than its line.
      root.style.scrollPaddingBottom = height ? `calc(${height + inset}px + var(--space-2))` : ''
      root.style.scrollPaddingTop = height ? 'var(--space-2)' : ''
    }
    makeRoom()
    const observer = new ResizeObserver(makeRoom)
    observer.observe(dock)
    return () => {
      observer.disconnect()
      body.style.paddingBottom = ''
      root.style.scrollPaddingBottom = ''
      root.style.scrollPaddingTop = ''
    }
  }, [inset])

  return (
    <div ref={ref} className={styles.dock} style={{ bottom: inset }} data-dock>
      {children}
    </div>
  )
}
