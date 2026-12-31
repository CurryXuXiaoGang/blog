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
  // `text` is prose, to be read without scrolling sideways; in code, a line break means something.
  const wrap = language === 'text'
  return (
    <div className={styles.codeBlock}>
      <div className={styles.codeHead}>
        {language && <span>{language}</span>}
        <CopyButton code={code} />
      </div>
      {/* Focusable so that long lines can be scrolled with the keyboard; wrapped ones need not be. */}
      <pre
        className={wrap ? styles.wrap : undefined}
        role="group"
        lang={htmlLang(lang)}
        aria-label={language ? t('codeIn', { n: language }) : t('code')}
        tabIndex={wrap ? undefined : 0}
      >
        {children}
      </pre>
    </div>
  )
}
