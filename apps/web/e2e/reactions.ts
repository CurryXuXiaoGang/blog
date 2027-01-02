/**
 * The requests that save and take back likes and favorites, shared by the specs that wait for them
 * or look at their addresses.
 */
import { expect, type Page } from '@playwright/test'

export const SITE = 'http://localhost:3100'
export const REACTIONS = '/api/v1/me/reactions'
export const OFFLINE_CANCEL = '/api/v1/me/offline-reactions/cancel'

/**
 * Resolves when the page's next like, favorite or cancellation has been saved. By address: the
 * view count is a POST too.
 */
export const written = (page: Page) =>
  page.waitForResponse(
    (r) =>
      r.request().method() === 'POST' &&
      [REACTIONS, OFFLINE_CANCEL].includes(new URL(r.url()).pathname) &&
      r.ok(),
  )

/** Every address the browser asks for from now on, decoded, with its query. None is left out. */
export function addresses(page: Page): string[] {
  const asked: string[] = []
  page.on('request', (r) => asked.push(decodeURIComponent(r.url())))
  return asked
}

/** The ids of the published posts, which only the feed shows. */
export async function postIds(page: Page, count: number): Promise<string[]> {
  const feed = await (await page.request.get('/feed.xml')).text()
  const ids = [...feed.matchAll(/urn:uuid:([0-9a-f-]{36})/g)].map(([, id]) => id!)
  expect(ids).toHaveLength(count)
  return ids
}

/** None of the addresses holds any of these words. */
export function expectWithout(asked: string[], words: string[]): void {
  expect(asked.filter((address) => words.some((word) => address.includes(word)))).toEqual([])
}
