'use client'

import type { ComponentProps, ReactNode } from 'react'
import { htmlLang } from '@/lib/i18n/lang'
import { useI18n } from '@/lib/i18n/LanguageProvider'

/*
 * What the renderer adds to an article, named in the interface language. The body around them
 * is marked with the post's language, so each one marks itself back (design D6).
 */

export function TaskCheckbox(props: ComponentProps<'input'>) {
  const { lang, t } = useI18n()
  return (
    <input {...props} lang={htmlLang(lang)} aria-label={t(props.checked ? 'done' : 'notDone')} />
  )
}

/** The table inside is content and names its own language. */
export function TableScroll({ children }: { children: ReactNode }) {
  const { lang, t } = useI18n()
  return (
    <div
      role="group"
      lang={htmlLang(lang)}
      aria-label={t('table')}
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- horizontally scrollable content must be keyboard-scrollable, required by axe scrollable-region-focusable
      tabIndex={0}
      style={{ overflowX: 'auto' }}
    >
      {children}
    </div>
  )
}

/** `as`: a level lower when the body has a level-one heading of its own. */
export function FootnoteHeading({ as: Tag, ...props }: ComponentProps<'h2'> & { as: 'h2' | 'h3' }) {
  const { lang, t } = useI18n()
  return (
    <Tag {...props} lang={htmlLang(lang)}>
      {t('footnotes')}
    </Tag>
  )
}

/** `reference`: "2", or "2-3" for the third mention of note 2. */
export function FootnoteBackref({
  reference,
  children,
  ...props
}: ComponentProps<'a'> & { reference: string }) {
  const { lang, t } = useI18n()
  return (
    <a {...props} lang={htmlLang(lang)} aria-label={t('backToReference', { n: reference })}>
      {children}
    </a>
  )
}
