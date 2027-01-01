'use client'

import { useEffect, useEffectEvent } from 'react'

/** Calls `then` after a back-forward restore: someone else may be signed in by now. */
export function useRestored(then: () => void): void {
  const restored = useEffectEvent(then)
  useEffect(() => {
    const show = (event: PageTransitionEvent) => {
      if (event.persisted) restored()
    }
    window.addEventListener('pageshow', show)
    return () => window.removeEventListener('pageshow', show)
  }, [])
}
