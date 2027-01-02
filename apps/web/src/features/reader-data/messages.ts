/** The words of exporting and erasing one's own data, per language. {wait} is a time to wait. */
import type { Lang } from '@/lib/i18n/lang'

export const zh = {
  myData: '我的数据',
  about:
    '你点赞或收藏后，博客会保存账号编号、昵称、点赞和收藏。昵称、点赞和收藏可以导出成一个 JSON 文件，也可以把这些数据全部删除。',
  exportData: '导出我的数据',
  exporting: '正在导出',
  exported: '已导出，文件名是 blog-data.json',
  exportFailed: '没有导出成功',
  exportTooOften: '每小时最多导出 5 次，请在 {wait}后再试',
  eraseData: '删除我的数据',
  // With following switched on, these three name the follows too.
  aboutFollows:
    '你点赞、收藏或关注后，博客会保存账号编号、点赞、收藏、关注和昵称。点赞、收藏、关注和昵称可以导出成一个 JSON 文件，也可以把这些数据全部删除。',
  eraseMeansFollows:
    '你的点赞、收藏、关注和昵称会马上删除，不能恢复。数据库备份里的副本会在 7 天后清除。你在 curryxu.com 的账号不受影响。',
  erasedFollows: '已删除你的点赞、收藏、关注和昵称',
  eraseQuestion: '删除你在博客的数据？',
  eraseMeans:
    '你的点赞、收藏和昵称会马上删除，不能恢复。数据库备份里的副本会在 7 天后清除。你在 curryxu.com 的账号不受影响。',
  confirmErase: '确认删除',
  cancel: '取消',
  erasing: '正在删除',
  erased: '已删除你的点赞、收藏和昵称',
  eraseFailed: '没有删除成功',
  eraseUnknown: '不确定有没有删除成功',
}

export type DataKey = keyof typeof zh

export const en: Record<DataKey, string> = {
  myData: 'My data',
  about:
    'Once you like or favorite a post, the blog keeps your account ID, nickname, likes and favorites. You can export your nickname, likes and favorites as a JSON file, or delete all of it.',
  exportData: 'Export my data',
  exporting: 'Exporting',
  exported: 'Exported as blog-data.json',
  exportFailed: 'That was not exported',
  exportTooOften: 'You can export 5 times an hour. Please try again in {wait}',
  eraseData: 'Delete my data',
  aboutFollows:
    'Once you like or favorite a post or follow an author, the blog keeps your account ID, likes, favorites, follows and nickname. You can export your likes, favorites, follows and nickname as a JSON file, or delete all of it.',
  eraseMeansFollows:
    'Your likes, favorites, follows and nickname are deleted right away and can’t be restored. Copies in database backups are gone after 7 days. Your curryxu.com account stays as it is.',
  erasedFollows: 'Your likes, favorites, follows and nickname have been deleted',
  eraseQuestion: 'Delete your data on the blog?',
  eraseMeans:
    'Your likes, favorites and nickname are deleted right away and can’t be restored. Copies in database backups are gone after 7 days. Your curryxu.com account stays as it is.',
  confirmErase: 'Confirm deletion',
  cancel: 'Cancel',
  erasing: 'Deleting',
  erased: 'Your likes, favorites and nickname have been deleted',
  eraseFailed: 'That was not deleted',
  eraseUnknown: 'We can’t tell whether that was deleted',
}

const tables = { zh, en }

export function dataText(lang: Lang, key: DataKey): string {
  return tables[lang][key]
}
