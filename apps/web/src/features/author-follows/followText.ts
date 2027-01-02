/** The words of following, per language. The notices' words are post-reactions' (design D59). */
import type { Lang } from '@/lib/i18n/lang'

type FollowKey = 'follow' | 'following' | 'self'

export const followText: Record<Lang, Record<FollowKey, string>> = {
  zh: { follow: '关注', following: '已关注', self: '这是你' },
  en: { follow: 'Follow', following: 'Following', self: 'This is you' },
}
