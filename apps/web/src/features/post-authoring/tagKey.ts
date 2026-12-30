/**
 * A tag as readers see it, by the API's rule (`tags.py`): no format characters (category Cf),
 * which nobody can see and which would make unseen or look-alike tags, and single spaces. The
 * joiner of emoji is one that shows. Empty when nothing does.
 */
export function cleanTag(name: string): string {
  const seen = name
    .replace(/(?!\u200d)\p{Cf}/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
  // the joiner and variation selectors only change what stands beside them
  return /^[\s\u200d\p{Variation_Selector}]*$/u.test(seen) ? '' : seen
}

/**
 * Which tags count as the same one here (design D2). The API's own key decides at publishing; it
 * folds case, which differs from lowercasing in a few characters.
 */
export const tagKey = (name: string) =>
  cleanTag(name).normalize('NFKC').replace(/\s/gu, '').toLowerCase()
