'use client'

import { useEffect, useState, type ComponentType } from 'react'

type Entry = ComponentType<{ authUrl: string }>

/**
 * What the writing page imports, and nothing else of this feature: every author's browser runs
 * that page, and only the site owner's, which is the only one to draw this, fetches the entry.
 */
export default function OwnerEntry({ authUrl }: { authUrl: string }) {
  const [entry, setEntry] = useState<{ Component: Entry } | null>(null)
  useEffect(() => {
    let current = true
    import('./AdminEntry')
      .then(({ default: Component }) => current && setEntry({ Component }))
      // The script did not arrive: the page is there without the link.
      .catch(() => {})
    return () => {
      current = false
    }
  }, [])
  return entry && <entry.Component authUrl={authUrl} />
}
