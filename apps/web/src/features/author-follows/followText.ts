/** The words of following, per language. The notices' words are post-reactions' (design D59). */
import type { Lang } from '@/lib/i18n/lang'

type FollowKey = 'follow' | 'following' | 'self'

export const followText: Record<Lang, Record<FollowKey, string>> = {
  zh: { follow: '关注', following: '已关注', self: '这是你' },
  en: { follow: 'Follow', following: 'Following', self: 'This is you' },
}

type ListKey = 'signedOut' | 'followedOne' | 'followedMany' | 'manage' | 'followsNobody' | 'noPosts'

/** The words of the followed authors' posts. */
export const followingText: Record<Lang, Record<ListKey, string>> = {
  zh: {
    signedOut: '登录后看你关注的人写的文章',
    followedOne: '你关注了 {n} 个人',
    followedMany: '你关注了 {n} 个人',
    manage: '管理',
    followsNobody: '还没有关注的人。在文章页点作者旁边的「关注」',
    noPosts: '你关注的人还没有公开的文章',
  },
  en: {
    signedOut: 'Sign in to see posts by the people you follow',
    followedOne: 'You follow {n} person',
    followedMany: 'You follow {n} people',
    manage: 'Manage',
    followsNobody: 'You don’t follow anyone yet. Select “Follow” next to an author on a post',
    noPosts: 'The people you follow have no public posts yet',
  },
}

type MineKey = 'title' | 'since' | 'unfollow' | 'unfollowed' | 'nobody'

/** The words of the followed authors on /me. */
export const myFollowsText: Record<Lang, Record<MineKey, string>> = {
  zh: {
    title: '我关注的人',
    since: '关注于 {date}',
    unfollow: '取消关注',
    unfollowed: '已取消关注',
    nobody: '还没有关注的人',
  },
  en: {
    title: 'People I follow',
    since: 'Followed on {date}',
    unfollow: 'Unfollow',
    unfollowed: 'Unfollowed',
    nobody: 'You don’t follow anyone yet',
  },
}
