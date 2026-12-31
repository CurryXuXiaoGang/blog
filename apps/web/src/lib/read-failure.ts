import { createLogger } from '@/lib/logging/logger'

/** What an article address may look like. */
export const SLUG = /^[a-z0-9-]{1,100}$/

const logger = createLogger()

/**
 * One warning for a read of the API that failed. Only these fields: no cookies, headers, query
 * string, response body or error message. A 404 is an answer, not a failure.
 */
export function logReadFailure(
  page: 'proxy' | 'home' | 'article' | 'tags' | 'archive' | 'search' | 'related' | 'author',
  { response, error }: { response?: Response; error?: unknown },
  slug?: string,
): void {
  if (response?.status === 404) return
  logger.warn('read-failed', {
    page,
    // The HTTP status, or without a response the class of the exception.
    reason: response?.status ?? (error as object | undefined)?.constructor.name,
    slug: slug !== undefined && SLUG.test(slug) ? slug : undefined,
  })
}
