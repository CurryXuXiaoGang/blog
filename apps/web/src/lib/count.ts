/**
 * A count in short form: 999, 1.9k, 12k, 1.2m. Always rounded down, so 999,999 is not written as
 * 1000k, and in whole numbers, so no fraction is a hair short. A ".0" is not written.
 */
export function shortCount(n: number): string {
  if (n < 1_000) return String(n)
  if (n < 10_000) return `${Math.floor(n / 100) / 10}k`
  if (n < 1_000_000) return `${Math.floor(n / 1_000)}k`
  return `${Math.floor(n / 100_000) / 10}m`
}
