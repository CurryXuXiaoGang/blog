'use client'

import { useState } from 'react'
import styles from './post.module.css'

export default function CopyButton({ code }: { code: string }) {
  const [status, setStatus] = useState('')

  async function copy() {
    try {
      // Inside the try: `navigator.clipboard` is missing altogether on insecure origins.
      await navigator.clipboard.writeText(code)
      setStatus('已复制')
    } catch {
      setStatus('复制失败')
    }
  }

  return (
    <>
      {/* Always in the DOM, so that screen readers hear the text when it appears. */}
      <span aria-live="polite">{status}</span>
      <button type="button" className={styles.copy} onClick={copy}>
        复制
      </button>
    </>
  )
}
