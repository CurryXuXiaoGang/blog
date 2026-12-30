/** Renders writing-page components under a chosen interface language. Tests only. */
import { act, render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { LanguageProvider, useI18n } from '@/lib/i18n/LanguageProvider'
import type { Lang } from '@/lib/i18n/lang'

export function renderIn(lang: Lang, ui: ReactNode) {
  let change: (next: Lang) => void = () => {}
  function Switch() {
    change = useI18n().setLang
    return null
  }
  const view = render(ui, {
    // A wrapper stays around the component on rerender.
    wrapper: ({ children }) => (
      <LanguageProvider initialLang={lang}>
        <Switch />
        {children}
      </LanguageProvider>
    ),
  })
  return { ...view, switchTo: (next: Lang) => act(() => change(next)) }
}
