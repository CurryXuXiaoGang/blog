'use client'

import { useEffect } from 'react'

/** Downloads what marks the section being read; without it the contents are still links. */
export default function TocFollow() {
  useEffect(() => {
    const started = import('./followSections').then(
      (m) => m.followSections(),
      () => undefined,
    )
    return () => void started.then((stop) => stop?.())
  }, [])
  return null
}
