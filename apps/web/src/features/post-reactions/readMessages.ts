import type { Lang } from '@/lib/i18n/lang'

export type ReadKey = 'readFailed' | 'retry' | 'like' | 'favorite' | 'share' | 'rail' | 'close'

/**
 * The words of the article page before the buttons' scripts are there. Apart from the other words
 * of this feature, so that every article does not download those (design D51).
 */
export const readText: Record<Lang, Record<ReadKey, string>> = {
  zh: {
    readFailed: '暂时读不出来',
    retry: '重试',
    like: '点赞',
    favorite: '收藏',
    share: '分享',
    rail: '互动',
    close: '关闭',
  },
  en: {
    readFailed: 'This can’t be loaded right now',
    retry: 'Try again',
    like: 'Like',
    favorite: 'Favorite',
    share: 'Share',
    rail: 'Actions',
    close: 'Close',
  },
}
