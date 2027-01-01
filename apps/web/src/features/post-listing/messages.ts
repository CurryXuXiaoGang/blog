/** The words of the post list, per language. {n} stands for the full number. */
import type { Lang } from '@/lib/i18n/lang'

const zh = {
  oneView: '阅读 {n}',
  views: '阅读 {n}',
  oneLike: '点赞 {n}',
  likes: '点赞 {n}',
}

type ListingKey = keyof typeof zh

const en: Record<ListingKey, string> = {
  oneView: '{n} view',
  views: '{n} views',
  oneLike: '{n} like',
  likes: '{n} likes',
}

const tables = { zh, en }

export function listingText(lang: Lang, key: ListingKey, n: number): string {
  return tables[lang][key].replace('{n}', n.toLocaleString('en-US'))
}
