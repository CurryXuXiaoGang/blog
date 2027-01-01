'use client'

import { useEffect, useEffectEvent, type RefObject } from 'react'
import { useI18n } from '@/lib/i18n/LanguageProvider'
import RailNotice, { type NoticeProps } from './RailNotice'
import { readText } from './readMessages'

type Props = Omit<NoticeProps, 'close' | 'onClose'> & {
  /** `back`: the reader closed it, so the focus returns to the button it came from. */
  onClose(back: boolean): void
  /** The part of the rail this notice belongs to: leaving it closes the notice. */
  owner: RefObject<HTMLElement | null>
}

/** A notice of the real buttons, which also closes once the reader turns elsewhere. */
export default function RailTip({ owner, onClose, ...notice }: Props) {
  const { lang } = useI18n()
  const leave = useEffectEvent(() => onClose(false))
  const { open } = notice

  useEffect(() => {
    if (!open) return
    const away = (event: Event) => {
      if (!owner.current?.contains(event.target as Node)) leave()
    }
    document.addEventListener('focusin', away)
    document.addEventListener('pointerdown', away)
    return () => {
      document.removeEventListener('focusin', away)
      document.removeEventListener('pointerdown', away)
    }
  }, [open, owner])

  return <RailNotice {...notice} close={readText[lang].close} onClose={() => onClose(true)} />
}
