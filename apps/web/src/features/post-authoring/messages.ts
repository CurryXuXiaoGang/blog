/**
 * Every string of the writing pages, per language (design 中英对照表). {name} stands for a value.
 * Apart from the public table, so that public pages do not download these (design D2).
 */
import type { Lang } from '@/lib/i18n/lang'

export const zh = {
  write: '写作',
  images: '图片',
  newPost: '写新文章',
  backHome: '回到博客首页',
  untitled: '无标题',
  draft: '草稿',
  published: '已发布',
  unpublished: '已下线',
  hasChanges: '有未发布的修改',
  lastSaved: '上次保存 {time}',
  hidden: '读者看不到',
  publishedOn: '发布于 {date}',
  keepWriting: '继续写',
  edit: '编辑',
  unsavedHere: '这台设备上没保存的内容',
  lastChanged: '最后改动 {time}',
  discard: '丢弃',
  loading: '正在读取',
  listFailed: '文章列表读不出来',
  noPosts: '还没有文章',
  retry: '重试',
  signInRequired: '需要登录',
  mfaRequired: '需要两步验证',
  notAuthor: '这个账号没有写作权限',
  unconfirmed: '登录状态无法确认',
  authUnavailable: '暂时无法确认身份',
  signIn: '去登录',
  mfaExplained: '写作后台要求用两步验证登录。如果刚开启，请重新登录一次。',
  mfaSignIn: '去用两步验证登录',
}

export type WriteKey = keyof typeof zh

export const en: Record<WriteKey, string> = {
  write: 'Write',
  images: 'Images',
  newPost: 'New post',
  backHome: 'Back to the blog home',
  untitled: 'Untitled',
  draft: 'Draft',
  published: 'Published',
  unpublished: 'Unpublished',
  hasChanges: 'Unpublished changes',
  lastSaved: 'Last saved {time}',
  hidden: 'Hidden from readers',
  publishedOn: 'Published {date}',
  keepWriting: 'Keep writing',
  edit: 'Edit',
  unsavedHere: 'Unsaved work on this device',
  lastChanged: 'Last changed {time}',
  discard: 'Discard',
  loading: 'Loading…',
  listFailed: 'The post list can’t be loaded',
  noPosts: 'No posts yet',
  retry: 'Try again',
  signInRequired: 'Sign-in required',
  mfaRequired: 'Two-step verification required',
  notAuthor: 'This account can’t write posts',
  unconfirmed: 'Couldn’t confirm your sign-in',
  authUnavailable: 'Can’t verify who you are right now',
  signIn: 'Sign in',
  mfaExplained:
    'Writing requires signing in with two-step verification. If you just turned it on, sign in again.',
  mfaSignIn: 'Sign in with two-step verification',
}

const tables = { zh, en }

/** A reason kept as state: worded only when shown, so that it follows the language. */
export type Problem = { key: WriteKey; values?: Record<string, string | number> }

export function write(
  lang: Lang,
  key: WriteKey,
  values: Record<string, string | number> = {},
): string {
  // A function, not a replacement string: a title holding {x} or $& stays as written.
  return tables[lang][key].replace(/\{(\w+)\}/g, (hole, name: string) =>
    String(values[name] ?? hole),
  )
}
