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

const timeFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

/** The same instant to the minute, as YYYY-MM-DD HH:mm. */
export function formatDateTime(iso: string): string {
  return `${formatDate(iso)} ${formatTime(iso)}`
}

/** Only the time of day, as HH:mm. */
export function formatTime(iso: string): string {
  return timeFormatter.format(new Date(iso))
}

/** To the second, as YYYY-MM-DD HH:mm:ss: what the time of a stop is quoted and known by. */
export function formatDateTimeSeconds(iso: string): string {
  // Time zones differ by whole minutes, so the seconds are the same in each.
  return `${formatDateTime(iso)}:${new Date(iso).toISOString().slice(17, 19)}`
}
