import { useEffect, useRef, type ReactNode } from 'react'
import { useKeyboardInset } from './useKeyboardInset'
import styles from './write.module.css'

const MARGIN = 8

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
      // A little more: browsers bring the caret into view, which is less high than its line.
      root.style.scrollPaddingBottom = height ? `${height + inset + MARGIN}px` : ''
    }
    makeRoom()
    const observer = new ResizeObserver(makeRoom)
    observer.observe(dock)
    return () => {
      observer.disconnect()
      body.style.paddingBottom = ''
      root.style.scrollPaddingBottom = ''
    }
  }, [inset])

  return (
    <div ref={ref} className={styles.dock} style={{ bottom: inset }} data-dock>
      {children}
    </div>
  )
}
