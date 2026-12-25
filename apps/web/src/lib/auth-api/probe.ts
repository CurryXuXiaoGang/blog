import type { AuthApi, LegalKind, CallContext } from './types'

// Probes a legal document once; used by the proxy layer to decide the HTTP status code (D17).
export async function probeLegalDocument(
  api: AuthApi,
  kind: LegalKind,
  ctx: CallContext,
): Promise<'ok' | 'unavailable'> {
  const result = await api.legalDocument(kind, ctx)
  return result.ok ? 'ok' : 'unavailable'
}
