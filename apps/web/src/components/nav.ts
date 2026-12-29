/** The header entries of curryxu.com, in its order (site-shell, design 入口与去处). */
export type NavItem =
  | { kind: 'link'; label: string; href: string }
  | { kind: 'group'; label: string; items: { label: string; description: string; href: string }[] }

export const NAV: NavItem[] = [
  { kind: 'link', label: '博客', href: '/' },
  { kind: 'link', label: '我的秘书', href: 'https://mysecretary.curryxu.com' },
  { kind: 'link', label: '每日 AI 新闻', href: 'https://curryxu.com/news' },
  {
    kind: 'group',
    label: '下载',
    items: [
      {
        label: '我的秘书',
        description: '用说话就能管日程的 AI 秘书',
        href: 'https://curryxu.com/download',
      },
    ],
  },
  { kind: 'link', label: '账号', href: 'https://curryxu.com/account' },
]
