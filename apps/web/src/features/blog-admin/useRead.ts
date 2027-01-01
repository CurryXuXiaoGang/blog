'use client'

import { useCallback, useEffect, useState } from 'react'
import type { AdminResult } from '@/lib/admin-api'

/**
 * What the API answers, read by the browser: null until it does. `slow` past one second
 * (design.md §6). `reload` reads again while what was read stays on the page.
 */
export function useRead<T>(read: () => Promise<AdminResult<T>>) {
  const [result, setResult] = useState<AdminResult<T> | null>(null)
  const [slow, setSlow] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let current = true
    const timer = setTimeout(() => setSlow(true), 1001)
    void read().then((answer) => {
      clearTimeout(timer)
      if (current) setResult(answer)
    })
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [read, attempt])

  const reload = useCallback(() => setAttempt((n) => n + 1), [])
  /** Starts over, as if the page had just opened. */
  const retry = useCallback(() => {
    setResult(null)
    setSlow(false)
    setAttempt((n) => n + 1)
  }, [])

  // A page brought back by the back button still shows what it read before.
  useEffect(() => {
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) retry()
    }
    window.addEventListener('pageshow', restored)
    return () => window.removeEventListener('pageshow', restored)
  }, [retry])

  return { result, slow, reload, retry }
}
