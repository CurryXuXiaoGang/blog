/**
 * The site owner's decisions on what writers submit and on their names and bios, through the API:
 * the pages for them are not there yet (add-blog-admin, add-profile-review-admin).
 */
import { expect, request, type APIRequestContext } from '@playwright/test'

const REVIEWS = '/api/v1/admin/reviews'

/** Signed in as the site owner, apart from the browser of the test. */
async function asOwner() {
  const plain = await request.newContext()
  const answer = await plain.get('http://127.0.0.1:5175/e2e/token?sub=e2e-author')
  const { token } = (await answer.json()) as { token: string }
  await plain.dispose()
  return request.newContext({
    baseURL: 'http://localhost:3100',
    extraHTTPHeaders: { Origin: 'http://localhost:3100', Cookie: `cx_access=${token}` },
  })
}

/** Where the submission with this title is decided on. */
async function waiting(owner: APIRequestContext, title: string): Promise<string> {
  const list = await owner.get(REVIEWS)
  expect(list.status()).toBe(200)
  const { items } = (await list.json()) as { items: { submissionId: string; title: string }[] }
  const submission = items.find((item) => item.title === title)
  expect(submission, `待审核里没有「${title}」`).toBeDefined()
  return `${REVIEWS}/${submission!.submissionId}`
}

/** The approval says which profile was read with the post; without one there is nothing to say. */
async function sendApproval(owner: APIRequestContext, review: string) {
  const detail = await owner.get(review)
  expect(detail.status()).toBe(200)
  const { profile } = (await detail.json()) as { profile: { seen: string } | null }
  return owner.post(`${review}/approve`, { data: { profileSeen: profile?.seen ?? '' } })
}

async function decide(title: string, action: 'approve' | 'return', data?: object): Promise<void> {
  const owner = await asOwner()
  const review = await waiting(owner, title)
  const done =
    action === 'approve'
      ? await sendApproval(owner, review)
      : await owner.post(`${review}/${action}`, { data })
  expect(done.ok(), `${action}: ${done.status()}`).toBe(true)
  await owner.dispose()
}

/** A writer with no profile cannot be approved: there is no name to publish under. */
export async function expectApprovalRefused(title: string): Promise<void> {
  const owner = await asOwner()
  const refused = await sendApproval(owner, await waiting(owner, title))
  expect(refused.status()).toBe(409)
  expect(await refused.json()).toMatchObject({ code: 'profile_missing' })
  await owner.dispose()
}

/** Makes the waiting submission with this title public. */
export const approve = (title: string) => decide(title, 'approve')

export const giveBack = (title: string, reason: string) => decide(title, 'return', { reason })

const PROFILE_REVIEWS = '/api/v1/admin/profile-reviews'

/** Decides on the waiting name or bio under this pen name. */
async function decideProfile(name: string, action: 'approve' | 'return', data?: object) {
  const owner = await asOwner()
  const list = await owner.get(PROFILE_REVIEWS)
  expect(list.status()).toBe(200)
  const { items } = (await list.json()) as {
    items: { profileId: string; seen: string; proposed: { name: string } }[]
  }
  const waits = items.find((item) => item.proposed.name === name)
  expect(waits, `待审核里没有笔名「${name}」`).toBeDefined()
  const done = await owner.post(`${PROFILE_REVIEWS}/${action}`, {
    data: { profileId: waits!.profileId, seen: waits!.seen, ...data },
  })
  expect(done.status()).toBe(204)
  await owner.dispose()
}

export const approveProfile = (name: string) => decideProfile(name, 'approve')

export const returnProfile = (name: string, reason: string) =>
  decideProfile(name, 'return', { reason })
