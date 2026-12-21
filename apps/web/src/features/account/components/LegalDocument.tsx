import type { LegalKind } from '@/lib/auth-api/types'
import { getAuthApi } from '@/lib/auth-api'
import { getCallContext } from '@/lib/session/next'
import { sanitizeLegalHtml } from '@/features/account/legal/sanitize'
import { RetryLink } from '@/components/RetryLink'
import styles from './legal-document.module.css'

interface LegalDocumentProps {
  kind: LegalKind
}

// Server component: fetches the document, sanitizes it, and renders the version and body.
// If the fetch fails here (race with the proxy check), renders an inline fallback.
export async function LegalDocument({ kind }: LegalDocumentProps) {
  const api = getAuthApi()
  const ctx = await getCallContext()
  const result = await api.legalDocument(kind, ctx)

  if (!result.ok) {
    return (
      <div className={styles.fallback}>
        <p>协议内容暂时无法加载，请稍后重试</p>
        <RetryLink />
      </div>
    )
  }

  const sanitized = sanitizeLegalHtml(result.value.html)

  return (
    <div className={styles.wrapper}>
      <p className={styles.version}>版本 {result.value.version}</p>
      {/* eslint-disable-next-line react/no-danger -- HTML is sanitized by sanitizeLegalHtml before rendering */}
      <div className={styles.body} dangerouslySetInnerHTML={{ __html: sanitized }} />
    </div>
  )
}
