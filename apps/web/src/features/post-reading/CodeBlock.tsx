import type { ReactNode } from 'react'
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
  children: ReactNode
}) {
  return (
    <div className={styles.codeBlock}>
      <div className={styles.codeHead}>
        {language && <span>{language}</span>}
        <CopyButton code={code} />
      </div>
      {/* Focusable so that long lines can be scrolled with the keyboard. */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- horizontally scrollable content must be keyboard-scrollable, required by axe scrollable-region-focusable */}
      <pre role="group" aria-label={language ? `代码，${language}` : '代码'} tabIndex={0}>
        {children}
      </pre>
    </div>
  )
}
