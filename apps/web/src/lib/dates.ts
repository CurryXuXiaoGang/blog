// en-CA writes dates as YYYY-MM-DD.
const formatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** The calendar date of an ISO 8601 instant in Asia/Shanghai, as YYYY-MM-DD. */
export function formatDate(iso: string): string {
  return formatter.format(new Date(iso))
}
