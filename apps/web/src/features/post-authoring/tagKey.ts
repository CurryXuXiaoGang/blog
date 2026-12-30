/**
 * Which tags count as the same one here (design D2). The API's own key decides at publishing; it
 * folds case, which differs from lowercasing in a few characters.
 */
export const tagKey = (name: string) => name.normalize('NFKC').replace(/\s/gu, '').toLowerCase()
