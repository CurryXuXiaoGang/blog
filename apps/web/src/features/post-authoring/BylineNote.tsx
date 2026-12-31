'use client'

import { useEffect, useState } from 'react'
import type { AdminApi } from '@/lib/admin-api'
import { useWriteText } from './useWriteText'
import styles from './write.module.css'

/**
 * Under which name the post will appear, and who can read drafts. A failure here says nothing about
 * the draft, so only the name is left out; saving reports its own.
 */
export default function BylineNote({ api }: { api: AdminApi }) {
  const [result, setResult] = useState<Awaited<ReturnType<AdminApi['profile']>> | null>(null)
  const t = useWriteText()
  useEffect(() => {
    let current = true
    void api.profile().then((read) => {
      if (current) setResult(read)
    })
    return () => {
      current = false
    }
  }, [api])

  // Nothing until it is known that author profiles are on.
  if (!result || (!result.ok && result.failure.kind === 'profiles_off')) return null
  return (
    <div>
      {result.ok && <p className={styles.hint}>{t('bylineName', { name: result.data.name })}</p>}
      <p className={styles.hint}>{t('draftPrivacy')}</p>
    </div>
  )
}
