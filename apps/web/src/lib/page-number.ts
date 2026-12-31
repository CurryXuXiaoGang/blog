const PAGE_NUMBER = /^[1-9][0-9]*$/

/** The page an address asks for: 1 when it names none, null when it is not a page number. */
export function pageNumber(raw: string | string[] | undefined): number | null {
  if (raw === undefined) return 1
  if (typeof raw !== 'string' || !PAGE_NUMBER.test(raw)) return null
  const page = Number(raw)
  // Larger numbers would reach the API in exponent form and be rejected as invalid.
  return Number.isSafeInteger(page) ? page : null
}
