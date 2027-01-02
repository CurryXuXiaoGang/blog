import type { Lang } from '@/lib/i18n/lang'

// Kept out of messages.ts: that table is downloaded with every article page (design D7).
export const NAV_TEXT: Record<Lang, { nav: string; all: string; ranking: string }> = {
  zh: { nav: '分类', all: '综合', ranking: '排行榜' },
  en: { nav: 'Categories', all: 'All', ranking: 'Most read' },
}
