/** Whether an address asks for the most liked order; null when its `sort` names no list. */
export function hotRequested(raw: string | string[] | undefined): boolean | null {
  if (raw === undefined) return false
  return raw === 'hot' ? true : null
}

/** The orders the API offers. An older API says nothing, which offers nothing (design D13). */
export function sortsOf(data: { sorts?: readonly string[] } | undefined): readonly string[] {
  return data?.sorts ?? []
}

/** Whether following authors is switched on. An older API says nothing: off. */
export function followingOf(data: { following?: boolean } | undefined): boolean {
  return data?.following ?? false
}
