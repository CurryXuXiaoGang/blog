export type HeaderReader = { get(name: string): string | null }

// Origin absent or not matching siteOrigin → 403; exact match → ok
export function assertSameOrigin(
  headers: HeaderReader,
  siteOrigin: string,
): { ok: true } | { ok: false; status: 403 } {
  const origin = headers.get('origin')
  if (origin === null || origin !== siteOrigin) {
    return { ok: false, status: 403 }
  }
  return { ok: true }
}
