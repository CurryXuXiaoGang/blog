'use client'

import { useI18n } from './LanguageProvider'
import type { MessageKey } from './messages'

/** A <nav> named in the interface language: an attribute cannot hold a <T>. */
export function LabelledNav({ k, ...props }: { k: MessageKey } & React.ComponentProps<'nav'>) {
  return <nav {...props} aria-label={useI18n().t(k)} />
}
