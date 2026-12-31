/**
 * The words only /subscribe uses, per language. Apart from the public table, so that the other
 * pages do not download them.
 */
import type { Lang } from '@/lib/i18n/lang'

export const zh = {
  subscribeDescription: '用订阅阅读器接收 curry 博客的新文章。',
  subscribeHelp:
    '把下面的订阅地址添加到订阅阅读器，有新文章时会自动收到。订阅里只有摘要，全文回博客看。',
  feedAddress: '订阅地址',
  openFeed: '打开订阅源',
}

export type SubscribeKey = keyof typeof zh

export const en: Record<SubscribeKey, string> = {
  subscribeDescription: "Get new posts from curry's blog in a feed reader.",
  subscribeHelp:
    'Add the address below to a feed reader to receive new posts. The feed has summaries only; read the full post on the blog.',
  feedAddress: 'Feed address',
  openFeed: 'Open the feed',
}

const tables = { zh, en }

export const subscribeText = (lang: Lang, key: SubscribeKey): string => tables[lang][key]
