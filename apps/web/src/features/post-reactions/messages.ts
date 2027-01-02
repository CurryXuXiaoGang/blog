/** The words of the likes, the favorites and /me, per language. {name} stands for a value. */
import type { Lang } from '@/lib/i18n/lang'
import { readText } from './readMessages'

export const zh = {
  ...readText.zh,
  like: '点赞',
  favorite: '收藏',
  reactions: '点赞和收藏',
  signInToReact: '登录后才能点赞和收藏',
  signInToFollow: '登录后才能关注',
  signIn: '登录',
  unconfirmed: '暂时无法确认身份',
  notSaved: '没有保存成功',
  tooOften: '操作太频繁，请在 {wait}后再试',
  seconds: '{n} 秒',
  minutes: '{n} 分钟',
  hours: '{n} 小时',
  viewFavorites: '查看我的收藏',

  me: '我的',
  meTitle: '我的 · curryxu',
  favorites: '我的收藏',
  loading: '正在读取',
  signInRequired: '需要登录',
  noFavorites: '还没有收藏',
  backHome: '回到博客首页',
  favoritedOn: '收藏于 {date}',
  unfavorite: '取消收藏',
  unfavoriteTitle: '取消收藏：{title}',
  unfavorited: '已取消收藏：{title}',
  offline: '已下线文章的点赞和收藏',
  offlinePost: '这篇文章已下线',
  likedOn: '点赞于 {date}',
  unlike: '取消点赞',
  unliked: '已取消点赞',
  unfavoritedOffline: '已取消收藏',
}

export type ReactionKey = keyof typeof zh

export const en: Record<ReactionKey, string> = {
  ...readText.en,
  like: 'Like',
  favorite: 'Favorite',
  reactions: 'Like and favorite',
  signInToReact: 'Sign in to like and favorite posts',
  signInToFollow: 'Sign in to follow authors',
  signIn: 'Sign in',
  unconfirmed: 'We can’t confirm who you are right now',
  notSaved: 'That was not saved',
  tooOften: 'Too many actions. Please try again in {wait}',
  seconds: '{n} s',
  minutes: '{n} min',
  hours: '{n} h',
  viewFavorites: 'View my favorites',

  me: 'My page',
  meTitle: 'My page · curryxu',
  favorites: 'My favorites',
  loading: 'Loading',
  signInRequired: 'Sign-in required',
  noFavorites: 'No favorites yet',
  backHome: 'Back to the blog home page',
  favoritedOn: 'Added on {date}',
  unfavorite: 'Remove',
  unfavoriteTitle: 'Remove: {title}',
  unfavorited: 'Removed from favorites: {title}',
  offline: 'Likes and favorites on posts taken offline',
  offlinePost: 'This post has been taken offline',
  likedOn: 'Liked on {date}',
  unlike: 'Unlike',
  unliked: 'Like removed',
  unfavoritedOffline: 'Removed from favorites',
}

const tables = { zh, en }

export function reactionText(
  lang: Lang,
  key: ReactionKey,
  values: Record<string, string | number> = {},
): string {
  // A function, not a replacement string: a title holding {x} or $& stays as written.
  return tables[lang][key].replace(/\{(\w+)\}/g, (hole, name: string) =>
    String(values[name] ?? hole),
  )
}
