import type { Category } from '@/lib/categories'
import type { Lang } from '@/lib/i18n/lang'

// Kept out of messages.ts: that table is downloaded with every article page (design D7).
const EN: Record<Category, string> = {
  AI: 'AI',
  软件: 'Software',
  硬件: 'Hardware',
  具身智能: 'Embodied AI',
  开发工具: 'Developer tools',
  项目管理: 'Project management',
  职场: 'Careers',
  商业: 'Business',
  生活: 'Life',
}

export const categoryLabel = (lang: Lang, category: Category): string =>
  lang === 'en' ? EN[category] : category

export const NAV_TEXT: Record<Lang, { nav: string; all: string }> = {
  zh: { nav: '分类', all: '综合' },
  en: { nav: 'Categories', all: 'All' },
}
