import type { Category } from '@/lib/categories'
import type { Lang } from '@/lib/i18n/lang'

// Kept out of messages.ts: that table is downloaded with every article page.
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

/** What a category is called in the interface. The tag saved on a post is always the category. */
export const categoryLabel = (lang: Lang, category: Category): string =>
  lang === 'en' ? EN[category] : category
