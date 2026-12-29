'use client'

import { usePathname } from 'next/navigation'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  htmlLang,
  isWritePath,
  LANG_COOKIE,
  parseRecord,
  pickLang,
  settle,
  type Account,
  type Lang,
  type LangRecord,
} from './lang'
import { translate, type MessageKey } from './messages'

interface I18n {
  lang: Lang
  /** A writing page: always Chinese, no language button. */
  fixed: boolean
  t: (key: MessageKey, values?: Record<string, string | number>) => string
  setLang: (lang: Lang) => void
  /** Takes the login service's answer. Not to be called when there was none. */
  follow: (account: Account) => void
  /**
   * fn is asked to save a click to the account, after it is recorded as unsaved. When the save
   * succeeds, pass both arguments to saved(). Returns the way to stop.
   */
  subscribeSave: (fn: (lang: Lang, click: number) => void) => () => void
  /**
   * Marks the record as the account's, unless a later save has been asked for or the page has
   * been in the back-forward cache since.
   */
  saved: (lang: Lang, click: number) => void
}

const Context = createContext<I18n>({
  lang: 'zh',
  fixed: false,
  t: (key, values) => translate('zh', key, values),
  setLang: () => {},
  follow: () => {},
  subscribeSave: () => () => {},
  saved: () => {},
})

export const useI18n = () => useContext(Context)

function writeCookie(value: string, extra = ''): void {
  const secure = location.protocol === 'https:' ? '; Secure' : ''
  try {
    document.cookie = `${LANG_COOKIE}=${value}; Path=/${extra}; SameSite=Lax${secure}`
  } catch {
    // Cookies are blocked: the choice lasts as long as this page.
  }
}

/** A session cookie, written on a click and on the login service's answer (design D10a). */
const remember = ({ lang, mark }: LangRecord) => writeCookie(mark ? `${lang}.${mark}` : lang)

const forget = () => writeCookie('', '; Max-Age=0')

function remembered(): LangRecord | null {
  try {
    const found = document.cookie.split('; ').find((c) => c.startsWith(`${LANG_COOKIE}=`))
    return parseRecord(found?.slice(LANG_COOKIE.length + 1))
  } catch {
    return null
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
  // Since the page was loaded or restored: the last click, and whether the answer was signed in.
  const visit = useRef<{ clicked: Lang | null; signedIn: boolean }>({
    clicked: null,
    signedIn: false,
  })
  const subscribers = useRef(new Set<(lang: Lang, click: number) => void>())
  const saves = useRef(0)
  // The language shown is the account's, or from a marked record: not this browser's to keep.
  const fromAccount = useRef(false)

  // The record is written here, before any save starts, so leaving the page does not lose it.
  const save = useCallback((next: Lang) => {
    remember({ lang: next, mark: 'unsaved' })
    fromAccount.current = true
    const click = ++saves.current
    subscribers.current.forEach((fn) => fn(next, click))
  }, [])

  const follow = useCallback(
    (account: Account) => {
      const { clicked, signedIn } = visit.current
      visit.current.signedIn = account.signedIn
      // A click on this page beats the answer; one made before it is saved now (design D10e).
      if (clicked) {
        if (account.signedIn && !signedIn) save(clicked)
        return
      }
      const record = remembered()
      const next = settle(record, account)
      if (!next) {
        // With neither, what is shown is the server's choice or a click that could not be kept.
        if (record || fromAccount.current) {
          if (record) forget()
          setPreference(pickLang(undefined, navigator.languages?.[0] ?? null))
        }
        fromAccount.current = false
        return
      }
      fromAccount.current = next.mark !== ''
      if (next.lang !== record?.lang || next.mark !== record.mark) remember(next)
      setPreference(next.lang)
    },
    [save],
  )

  const subscribeSave = useCallback((fn: (lang: Lang, click: number) => void) => {
    subscribers.current.add(fn)
    return () => {
      subscribers.current.delete(fn)
    }
  }, [])

  const saved = useCallback((done: Lang, click: number) => {
    const record = remembered()
    if (click === saves.current && record?.lang === done && record.mark === 'unsaved') {
      remember({ lang: done, mark: 'account' })
    }
  }, [])

  // The layout is not drawn again on a change of page or language, so <html> is set from here.
  useLayoutEffect(() => {
    document.documentElement.lang = htmlLang(lang)
  }, [lang])

  // A page restored from the back-forward cache still shows the language it was left in, and
  // starts over: the record now, then the next answer.
  useEffect(() => {
    // Without a record (deleted elsewhere, or cookies blocked) what is known stays.
    const look = () => {
      const found = remembered()
      if (found) fromAccount.current = found.mark !== ''
      return found
    }
    look()
    // Someone else may be signed in by the restore, so a save sent before it no longer counts
    // (design D20). Also on the way in: its answer can arrive before pageshow does.
    const leave = (event: PageTransitionEvent) => {
      if (event.persisted) saves.current++
    }
    const restore = (event: PageTransitionEvent) => {
      if (!event.persisted) return
      saves.current++
      visit.current = { clicked: null, signedIn: false }
      const found = look()
      if (found) setPreference(found.lang)
    }
    window.addEventListener('pagehide', leave)
    window.addEventListener('pageshow', restore)
    return () => {
      window.removeEventListener('pagehide', leave)
      window.removeEventListener('pageshow', restore)
    }
  }, [])

  const value = useMemo<I18n>(
    () => ({
      lang,
      fixed,
      t: (key, values) => translate(lang, key, values),
      setLang: (next) => {
        if (fixed) return
        setPreference(next)
        visit.current.clicked = next
        fromAccount.current = false
        if (visit.current.signedIn) save(next)
        else remember({ lang: next, mark: '' })
      },
      follow,
      subscribeSave,
      saved,
    }),
    [lang, fixed, save, follow, subscribeSave, saved],
  )

  return <Context.Provider value={value}>{children}</Context.Provider>
}
