import { stripQuery } from '@/lib/logging/strip-query'

// Next has no setting for what it logs, so the console is the only place to filter it.
export function register(): void {
  const original = console.error
  console.error = (...args: unknown[]) => original(...args.map(stripQuery))
}
