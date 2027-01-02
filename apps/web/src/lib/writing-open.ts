import { apiOptions } from '@/lib/api'
import { getOpenWriting } from '@/lib/api-client'
import { logReadFailure } from '@/lib/read-failure'

/** Whether anybody signed in may write; the API answers 404 while not, and unread counts as not. */
export async function writingIsOpen(page: 'home' | 'tags' | 'ranking'): Promise<boolean> {
  const { data, response, error } = await getOpenWriting(apiOptions())
  if (!data) logReadFailure(page, { response, error })
  return data !== undefined
}
