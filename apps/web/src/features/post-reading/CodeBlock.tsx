'use client'

import type { ReactNode } from 'react'
import { htmlLang } from '@/lib/i18n/lang'
import { useI18n } from '@/lib/i18n/LanguageProvider'
import CopyButton from './CopyButton'
import styles from './post.module.css'

export default function CodeBlock({
  code,
  language,
  children,
}: {
  /** The raw source, for the copy button. */
  code: string
  language?: string
  /** The code as shown; it names its own language. */
  children: ReactNode
}) {
  const { lang, t } = useI18n()
  return (
    <div className={styles.codeBlock}>
      <div className={styles.codeHead}>
        {language && <span>{language}</span>}
        <CopyButton code={code} />
      </div>
      {/* Focusable so that long lines can be scrolled with the keyboard. */}
      <pre
        role="group"
        lang={htmlLang(lang)}
        aria-label={language ? t('codeIn', { n: language }) : t('code')}
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- horizontally scrollable content must be keyboard-scrollable, required by axe scrollable-region-focusable
        tabIndex={0}
      >
        {children}
      </pre>
    </div>
  )
}
