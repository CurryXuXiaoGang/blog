/**
 * The site owner's decisions on what writers submit, through the API: the pages for them are not
 * there yet (add-blog-admin).
 */
import { expect, request } from '@playwright/test'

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

async function decide(title: string, action: 'approve' | 'return', data?: object): Promise<void> {
  const owner = await asOwner()
  const list = await owner.get(REVIEWS)
  expect(list.status()).toBe(200)
  const { items } = (await list.json()) as { items: { submissionId: string; title: string }[] }
  const submission = items.find((item) => item.title === title)
  expect(submission, `待审核里没有「${title}」`).toBeDefined()
  const path = `${REVIEWS}/${submission!.submissionId}/${action}`
  const done = await owner.post(path, data ? { data } : {})
  expect(done.ok(), `${action}: ${done.status()}`).toBe(true)
  await owner.dispose()
}

/** Makes the waiting submission with this title public. */
export const approve = (title: string) => decide(title, 'approve')

export const giveBack = (title: string, reason: string) => decide(title, 'return', { reason })
