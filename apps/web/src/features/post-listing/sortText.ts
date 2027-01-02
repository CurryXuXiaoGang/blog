import type { Lang } from '@/lib/i18n/lang'

// Kept out of messages.ts: that table is downloaded with every article page.
export const SORT_TEXT: Record<
  Lang,
  {
    nav: string
    latest: string
    hot: string
    hotHeading: string
    hotTitle: string
    following: string
  }
> = {
  zh: {
    nav: '排序',
    latest: '最新',
    hot: '最热',
    hotHeading: '最热文章',
    hotTitle: '最热 · curryxu',
    following: '喜欢',
  },
  en: {
    nav: 'Sort',
    latest: 'Latest',
    hot: 'Most liked',
    hotHeading: 'Most liked posts',
    hotTitle: 'Most liked · curryxu',
    following: 'Following',
  },
}
