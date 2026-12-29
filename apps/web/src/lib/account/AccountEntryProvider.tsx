'use client'

import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useI18n } from '../i18n/LanguageProvider'
import { dropUnsentSaves, fetchSignedIn, saveLanguage, type SignedIn } from './signedIn'

export type AccountEntry = 'pending' | 'signed-in' | 'signed-out'

interface Value {
  entry: AccountEntry
  authUrl: string
}

const Context = createContext<Value>({ entry: 'pending', authUrl: 'https://curryxu.com' })

export const useAccountEntry = () => useContext(Context)

/**
 * Whether the reader is signed in, kept in page memory only. Asked once per page load and again
 * after a back-forward restore (design D11), never on a change of page.
 */
export function AccountEntryProvider({
  authUrl,
  children,
}: {
  authUrl: string
  children: React.ReactNode
}) {
  const { follow, subscribeSave, saved } = useI18n()
  const [entry, setEntry] = useState<AccountEntry>('pending')
  const [restores, setRestores] = useState(0)
  // The question being waited on. An answer to any other one is out of date.
  const question = useRef<Promise<SignedIn | null> | null>(null)

  // Before the question: follow() can ask for a save at once.
  useEffect(
    () =>
      subscribeSave((lang, click) => {
        void saveLanguage(authUrl, lang).then((ok) => {
          if (ok) saved(lang, click)
        })
      }),
    [authUrl, subscribeSave, saved],
  )

  useEffect(() => {
    const asked = (question.current ??= fetchSignedIn(authUrl))
    let stopped = false
    // Only fills the empty place: after a restore, what was shown stays until the answer.
    const timer = setTimeout(
      () => setEntry((shown) => (shown === 'pending' ? 'signed-out' : shown)),
      1000,
    )
    void asked.then((answer) => {
      if (stopped || question.current !== asked) return
      clearTimeout(timer)
      setEntry(answer?.signedIn ? 'signed-in' : 'signed-out')
      if (answer) follow(answer)
    })
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [authUrl, follow, restores])

  useEffect(() => {
    // Dropped on the way into the cache: its answer can arrive before pageshow does.
    const leave = (event: PageTransitionEvent) => {
      if (!event.persisted) return
      question.current = null
      // Someone else may be signed in by the restore (design D20).
      dropUnsentSaves()
    }
    const restore = (event: PageTransitionEvent) => {
      if (!event.persisted) return
      question.current = null
      setRestores((n) => n + 1)
    }
    window.addEventListener('pagehide', leave)
    window.addEventListener('pageshow', restore)
    return () => {
      window.removeEventListener('pagehide', leave)
      window.removeEventListener('pageshow', restore)
    }
  }, [])

  const value = useMemo(() => ({ entry, authUrl }), [entry, authUrl])

  return <Context.Provider value={value}>{children}</Context.Provider>
}
