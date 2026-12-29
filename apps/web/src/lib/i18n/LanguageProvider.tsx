'use client'

import { usePathname } from 'next/navigation'
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { htmlLang, isWritePath, LANG_COOKIE, type Lang } from './lang'
import { translate, type MessageKey } from './messages'

interface I18n {
  lang: Lang
  /** A writing page: always Chinese, no language button. */
  fixed: boolean
  t: (key: MessageKey, values?: Record<string, string | number>) => string
  setLang: (lang: Lang) => void
}

const Context = createContext<I18n>({
  lang: 'zh',
  fixed: false,
  t: (key, values) => translate('zh', key, values),
  setLang: () => {},
})

export const useI18n = () => useContext(Context)

/** A session cookie, written only on a click (design D2). The page works without it. */
function remember(lang: Lang): void {
  const secure = location.protocol === 'https:' ? '; Secure' : ''
  try {
    document.cookie = `${LANG_COOKIE}=${lang}; Path=/; SameSite=Lax${secure}`
  } catch {
    // Cookies are blocked: the choice lasts as long as this page.
  }
}

function remembered(): Lang | undefined {
  try {
    const found = document.cookie.split('; ').find((c) => c.startsWith(`${LANG_COOKIE}=`))
    const value = found?.slice(LANG_COOKIE.length + 1)
    return value === 'zh' || value === 'en' ? value : undefined
  } catch {
    return undefined
  }
}

export function LanguageProvider({
  initialLang,
  children,
}: {
  initialLang: Lang
  children: React.ReactNode
}) {
  const [preference, setPreference] = useState(initialLang)
  const fixed = isWritePath(usePathname())
  const lang = fixed ? 'zh' : preference

  // The layout is not drawn again on a change of page or language, so <html> is set from here.
  useLayoutEffect(() => {
    document.documentElement.lang = htmlLang(lang)
  }, [lang])

  // A page restored from the back-forward cache still shows the language it was left in.
  useEffect(() => {
    const restore = (event: PageTransitionEvent) => {
      const found = event.persisted ? remembered() : undefined
      if (found) setPreference(found)
    }
    window.addEventListener('pageshow', restore)
    return () => window.removeEventListener('pageshow', restore)
  }, [])

  const value = useMemo<I18n>(
    () => ({
      lang,
      fixed,
      t: (key, values) => translate(lang, key, values),
      setLang: (next) => {
        if (fixed) return
        setPreference(next)
        remember(next)
      },
    }),
    [lang, fixed],
  )

  return <Context.Provider value={value}>{children}</Context.Provider>
}
