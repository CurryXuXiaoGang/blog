/** Proves: blog-admin / 后台的栏目（文章和资料一起排、超过一页、空与失败） */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdminApi } from '@/lib/admin-api'
import { readPending, stillWaits, type PendingItem } from './readPending'

/** Minutes past 2027-01-01 03:00, each side oldest first. */
let posts: number[] = []
let profiles: number[] = []
const at = (minute: number) => new Date(Date.UTC(2027, 0, 1, 3, minute)).toISOString()

function paged<T>(all: T[]) {
  return vi.fn(async (page: number, pageSize: number) => {
    expect(pageSize).toBeLessThanOrEqual(50)
    const items = all.slice((page - 1) * pageSize, page * pageSize)
    return { ok: true, data: { items, total: all.length, page, pageSize } }
  })
}
const post = (minute: number) => ({ submissionId: `s${minute}`, submittedAt: at(minute) })
const profile = (minute: number) => ({
  profileId: `p${minute}`,
  seen: `seen${minute}`,
  proposedAt: at(minute),
})

let reviews = paged([post(0)])
let profileReviews = paged([profile(0)])
const api = () => ({ reviews, profileReviews }) as unknown as AdminApi

const named = (items: PendingItem[]) =>
  items.map((item) =>
    item.kind === 'post' ? item.post.submissionId : (item.profile.profileId as string),
  )

async function read(page: number) {
  window.history.replaceState(null, '', `/write/admin?page=${page}`)
  reviews = paged(posts.map(post))
  profileReviews = paged(profiles.map(profile))
  const result = await readPending(api())
  expect(result.ok).toBe(true)
  return result.ok ? result.data : null!
}

beforeEach(() => {
  posts = []
  profiles = []
})

describe('待审核的合并', () => {
  it('文章和资料一起排 / 按提交时间，总数相加', async () => {
    posts = [1, 3]
    profiles = [2]
    const data = await read(1)
    expect(named(data.items)).toEqual(['s1', 'p2', 's3'])
    expect(data).toMatchObject({ total: 3, page: 1, pageSize: 10 })
  })

  it('文章和资料一起排 / 同一时间文章在前', async () => {
    posts = [5]
    profiles = [5]
    expect(named((await read(1)).items)).toEqual(['s5', 'p5'])
  })

  it('超过一页 / 交错的 12 项，两页没有重复和遗漏', async () => {
    posts = [0, 2, 4, 6, 8, 10]
    profiles = [1, 3, 5, 7, 9, 11]
    const first = named((await read(1)).items)
    const second = named((await read(2)).items)
    expect(first).toEqual(['s0', 'p1', 's2', 'p3', 's4', 'p5', 's6', 'p7', 's8', 'p9'])
    expect(second).toEqual(['s10', 'p11'])
  })

  it('超过一页 / 一边超过 50 项时分几次读', async () => {
    posts = [200]
    profiles = Array.from({ length: 65 }, (_, n) => n)
    const data = await read(6)
    expect(named(data.items)).toEqual(Array.from({ length: 10 }, (_, n) => `p${n + 50}`))
    expect(profileReviews.mock.calls).toEqual([
      [1, 50],
      [2, 50],
    ])
    expect(named((await read(7)).items)).toEqual(['p60', 'p61', 'p62', 'p63', 'p64', 's200'])
  })

  it('超过一页 / 页码过了末页时停在最后一页', async () => {
    posts = [0, 1, 2, 3, 4]
    profiles = [5, 6, 7, 8, 9]
    const data = await read(2)
    expect(data.page).toBe(1)
    expect(data.items).toHaveLength(10)
  })

  it('空与失败 / 任一边读不出来就是读不出来', async () => {
    window.history.replaceState(null, '', '/write/admin')
    const failed = vi.fn(async () => ({
      ok: false,
      failure: { kind: 'server' as const, status: 500 },
    }))
    const empty = paged([])
    for (const sides of [
      { reviews: failed, profileReviews: empty },
      { reviews: empty, profileReviews: failed },
    ]) {
      const result = await readPending(sides as unknown as AdminApi)
      expect(result).toEqual({ ok: false, failure: { kind: 'server', status: 500 } })
    }
  })
})

describe('决定没有回音以后', () => {
  beforeEach(() => {
    profileReviews = paged(Array.from({ length: 60 }, (_, n) => profile(n)))
  })

  it('还在不在 / 翻到后面的页也找得到', async () => {
    expect(await stillWaits(api(), 'p55', 'seen55')).toBe(true)
  })

  it('还在不在 / 作者又改过或已经没有了都算不在', async () => {
    expect(await stillWaits(api(), 'p55', 'old')).toBe(false)
    expect(await stillWaits(api(), 'p99', 'seen99')).toBe(false)
  })

  it('还在不在 / 读不出来就是不知道', async () => {
    const failed = vi.fn(async () => ({ ok: false, failure: { kind: 'network' as const } }))
    const sides = { profileReviews: failed } as unknown as AdminApi
    expect(await stillWaits(sides, 'p1', 'seen1')).toBeNull()
  })
})
