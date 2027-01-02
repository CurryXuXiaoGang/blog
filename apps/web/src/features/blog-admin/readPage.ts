import type { AdminResult } from '@/lib/admin-api'

const PAGE_NUMBER = /^[1-9][0-9]*$/

type Page = { items: unknown[]; total: number; pageSize: number }

/** Reads the page named in the address; one past the end becomes the last one. */
export async function readPage<T extends Page>(
  list: (page: number) => Promise<AdminResult<T>>,
): Promise<AdminResult<T>> {
  const raw = new URLSearchParams(window.location.search).get('page') ?? ''
  const page = PAGE_NUMBER.test(raw) && Number.isSafeInteger(Number(raw)) ? Number(raw) : 1
  const result = await list(page)
  if (result.ok && result.data.items.length === 0 && result.data.total > 0) {
    return list(Math.ceil(result.data.total / result.data.pageSize))
  }
  return result
}
