/**
 * The posts and the profile changes that wait, as one list. Each comes from its own endpoint,
 * oldest first; there are few enough writers to put them together here (design D2).
 */
import type { AdminApi, AdminResult } from '@/lib/admin-api'
import type { PendingProfile, PendingReview } from '@/lib/api-client'
import { pageInAddress } from './readPage'

export type PendingItem =
  { kind: 'post'; post: PendingReview } | { kind: 'profile'; profile: PendingProfile }

export type PendingPage = { items: PendingItem[]; total: number; page: number; pageSize: number }

const SIZE = 10
const MOST_AT_ONCE = 50

type List<T> = (
  page: number,
  pageSize: number,
) => Promise<AdminResult<{ items: T[]; total: number }>>

/** The oldest `count` of one side, and how many it has in all. */
async function earliest<T>(list: List<T>, count: number) {
  const size = Math.min(count, MOST_AT_ONCE)
  const first = await list(1, size)
  if (!first.ok) return first
  const { total } = first.data
  const items = [...first.data.items]
  for (let page = 2; items.length < Math.min(count, total); page++) {
    const next = await list(page, size)
    if (!next.ok) return next
    // Fewer than a moment ago: what was handled meanwhile shows on the next read.
    if (next.data.items.length === 0) break
    items.push(...next.data.items)
  }
  return { ok: true as const, data: { items: items.slice(0, count), total } }
}

async function read(api: AdminApi, page: number): Promise<AdminResult<PendingPage>> {
  const [posts, profiles] = await Promise.all([
    earliest((number, size) => api.reviews(number, size), page * SIZE),
    earliest((number, size) => api.profileReviews(number, size), page * SIZE),
  ])
  if (!posts.ok) return posts
  if (!profiles.ok) return profiles
  const waiting: [number, PendingItem][] = [
    ...posts.data.items.map((post): [number, PendingItem] => [
      Date.parse(post.submittedAt),
      { kind: 'post', post },
    ]),
    ...profiles.data.items.map((profile): [number, PendingItem] => [
      Date.parse(profile.proposedAt),
      { kind: 'profile', profile },
    ]),
  ]
  // A stable sort: at the same moment the post comes first, and each side keeps its own order.
  waiting.sort(([a], [b]) => a - b)
  return {
    ok: true,
    data: {
      items: waiting.slice((page - 1) * SIZE, page * SIZE).map(([, item]) => item),
      total: posts.data.total + profiles.data.total,
      page,
      pageSize: SIZE,
    },
  }
}

/** Reads the page named in the address; one past the end becomes the last one. */
export async function readPending(api: AdminApi): Promise<AdminResult<PendingPage>> {
  const result = await read(api, pageInAddress())
  if (result.ok && result.data.items.length === 0 && result.data.total > 0) {
    return read(api, Math.ceil(result.data.total / SIZE))
  }
  return result
}

/**
 * Whether what the site owner read still waits; null when that cannot be told. Asked after a
 * decision that got no answer, so the whole list is looked through, not only the page shown.
 */
export async function stillWaits(
  api: AdminApi,
  profileId: string,
  seen: string,
): Promise<boolean | null> {
  for (let page = 1; ; page++) {
    const result = await api.profileReviews(page, MOST_AT_ONCE)
    if (!result.ok) return null
    const found = result.data.items.find((item) => item.profileId === profileId)
    if (found) return found.seen === seen
    if (page * MOST_AT_ONCE >= result.data.total) return false
  }
}
