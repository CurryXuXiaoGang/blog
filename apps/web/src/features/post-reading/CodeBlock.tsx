import type { ReactNode } from 'react'

export default function CodeBlock({
  language,
  children,
}: {
  /** The raw source, for the copy button (Task 7). */
  code: string
  language?: string
  children: ReactNode
}) {
  return (
    <div>
      {language && <span>{language}</span>}
      {/* Focusable so that long lines can be scrolled with the keyboard. */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- horizontally scrollable content must be keyboard-scrollable, required by axe scrollable-region-focusable */}
      <pre role="group" aria-label={language ? `代码，${language}` : '代码'} tabIndex={0}>
        {children}
      </pre>
    </div>
  )
}
