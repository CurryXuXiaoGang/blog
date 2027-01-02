'use client'

import { useRef, useState, type ReactNode } from 'react'
import RailButton from './RailButton'
import RailTip from './RailTip'
import styles from './rail.module.css'
import { useReactionText } from './useReactionText'

type Props = {
  /** The article's canonical address, not the one it was opened by. */
  url: string
  title: string
  icon: ReactNode
}

/**
 * The share button of the rail. It looks at no switch and no login, and connects to nothing: the
 * system's own sharing on a touch screen, the clipboard elsewhere.
 */
export default function ShareAction({ url, title, icon }: Props) {
  const t = useReactionText()
  const [told, setTold] = useState<'linkCopied' | 'copyFailed' | null>(null)
  const part = useRef<HTMLDivElement>(null)

  async function share(): Promise<void> {
    // Emptied first, so that the same answer is read out again.
    setTold(null)
    // Desktop browsers have a system panel too; there the reader expects the address copied.
    if (window.matchMedia('(pointer: coarse)').matches && 'share' in navigator) {
      try {
        await navigator.share({ url, title })
      } catch (error) {
        // The reader closed the panel.
        if ((error as Error).name !== 'AbortError') setTold('copyFailed')
      }
      return
    }
    try {
      await navigator.clipboard.writeText(url)
      setTold('linkCopied')
    } catch {
      setTold('copyFailed')
    }
  }

  return (
    <div ref={part} className={styles.part}>
      <RailButton action="share" icon={icon} label={t('share')} onClick={() => void share()} />
      <RailTip
        owner={part}
        open={told !== null}
        onClose={(back) => {
          if (back) part.current?.querySelector('button')?.focus()
          setTold(null)
        }}
      >
        {told && (
          <>
            <span>{t(told)}</span>
            {told === 'copyFailed' && <span className={styles.address}>{url}</span>}
          </>
        )}
      </RailTip>
    </div>
  )
}
