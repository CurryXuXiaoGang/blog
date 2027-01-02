import type { Lang } from '@/lib/i18n/lang'

// Kept out of messages.ts: that table is downloaded with every article page.
export const RANKING_TEXT: Record<Lang, { heading: string; empty: string; title: string }> = {
  zh: { heading: '排行榜', empty: '还没有阅读记录', title: '排行榜 · curryxu' },
  en: { heading: 'Most read', empty: 'No reads yet', title: 'Most read · curryxu' },
}
