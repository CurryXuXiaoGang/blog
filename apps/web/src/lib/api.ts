/** Options for calling the backend from server components with the generated client. */
export function apiOptions(): { baseUrl: string; cache: 'no-store'; signal: AbortSignal } {
  return {
    baseUrl: process.env['API_INTERNAL_URL'] ?? 'http://127.0.0.1:8000',
    cache: 'no-store',
    signal: AbortSignal.timeout(3000),
  }
}
