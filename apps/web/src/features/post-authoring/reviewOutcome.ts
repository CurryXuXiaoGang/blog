/**
 * What became of a submission or a withdrawal, told by the post itself: an action can end well and
 * yet find that the site owner has already decided (design D16).
 */
import type { WriteKey } from './messages'
import { isPending, same, type SaveState } from './saveController'

/** The sentence for it; null where the page says already why nothing was done. */
export function reviewOutcome(
  kind: 'submit' | 'withdraw',
  seen: SaveState,
  now: SaveState,
): WriteKey | null {
  const { post } = now
  if (!post) return null
  const isPublic = post.status === 'published' && !post.hasUnpublishedChanges && !post.review
  const clean = !now.action && !now.failure && !now.refreshed && !now.conflict
  if (kind === 'submit') {
    // Waiting, or decided on, it may also be by a submission made elsewhere.
    // Not sent by this click: what the post is like now came about elsewhere.
    if (!clean || now.withheld) return null
    if (isPending(post)) return 'submittedNow'
    if (post.review) return 'returnedNow'
    return isPublic ? 'approvedNow' : null
  }
  if (isPending(post)) return null
  const submitted = seen.post
  // With something else in it, it was changed and submitted anew elsewhere: that has to be said.
  if (post.review) return submitted && same(post, submitted) ? 'returnedNow' : null
  // Withdrawing makes no version. A new one that readers see with just what was submitted was
  // approved; with something else in it, the changes were given up elsewhere.
  if (isPublic && submitted && post.version !== submitted.version && same(post, submitted)) {
    return 'approvedFirst'
  }
  return post.version === submitted?.version && !now.action ? 'withdrawnNow' : null
}
