'use client'

import { useState } from 'react'
import { htmlLang } from '@/lib/i18n/lang'
import { useI18n } from '@/lib/i18n/LanguageProvider'
import styles from './post.module.css'

export default function CopyButton({ code }: { code: string }) {
  const { lang, t } = useI18n()
  // Which result, not its text: the text follows the language.
  const [status, setStatus] = useState<'' | 'copied' | 'copyFailed'>('')

  async function copy() {
    try {
      // Inside the try: `navigator.clipboard` is missing altogether on insecure origins.
      await navigator.clipboard.writeText(code)
      setStatus('copied')
    } catch {
      setStatus('copyFailed')
    }
  }

  return (
    <>
      {/* Always in the DOM, so that screen readers hear the text when it appears. */}
      <span aria-live="polite" lang={htmlLang(lang)}>
        {status && t(status)}
      </span>
      <button type="button" lang={htmlLang(lang)} className={styles.copy} onClick={copy}>
        {t('copy')}
      </button>
    </>
  )
}
