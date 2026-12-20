import { isIP } from 'node:net'

// Takes the item at position (count - trustedHops) in the comma-split XFF chain.
// Returns null when the value is absent, the hop count exceeds the chain length,
// or the extracted item fails net.isIP (not a valid single IP address).
export function resolveClientIp(forwardedFor: string | null, trustedHops: number): string | null {
  if (!forwardedFor) {
    return null
  }
  const items = forwardedFor.split(',')
  if (trustedHops > items.length) {
    return null
  }
  const item = items[items.length - trustedHops]?.trim() ?? ''
  return isIP(item) !== 0 ? item : null
}
