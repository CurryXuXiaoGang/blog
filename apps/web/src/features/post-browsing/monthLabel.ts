import type { Lang } from '@/lib/i18n/lang'
import { translate } from '@/lib/i18n/messages'

// Why UTC: the month is already a calendar month; no time zone may move it.
const englishName = new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' })

/** A month as the API writes it (YYYY-MM), in the interface language. */
export function monthLabel(lang: Lang, month: string): string {
  const [year, number] = month.split('-').map(Number) as [number, number]
  // Chinese writes the number, English the name: each string takes the one it needs.
  const name = englishName.format(Date.UTC(year, number - 1))
  return translate(lang, 'monthName', { year, number, name })
}
