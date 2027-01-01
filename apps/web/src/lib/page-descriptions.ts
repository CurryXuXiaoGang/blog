// Why not messages.ts: the browser never shows these, so it should not download them.
import type { Lang } from '@/lib/i18n/lang'

export const descriptions = {
  zh: {
    home: '读 AI、软件、硬件、具身智能、开发工具、项目管理、职场、商业和生活方面的文章。',
    tags: '按标签浏览博客文章。',
    archive: '按月份浏览博客文章。',
  },
  en: {
    home: 'Posts on AI, software, hardware, embodied AI, developer tools, project management, careers, business and life.',
    tags: 'Browse blog posts by tag.',
    archive: 'Browse blog posts by month.',
  },
}

export function pageDescription(lang: Lang, page: 'home' | 'tags' | 'archive'): string {
  return descriptions[lang][page]
}
