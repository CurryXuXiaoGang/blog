import type { MessageKey } from '@/lib/i18n/messages'

/** The header entries of curryxu.com, in its order (site-shell, design 入口与去处). */
export type NavItem =
  | { kind: 'link'; label: MessageKey; href: string }
  | {
      kind: 'group'
      label: MessageKey
      items: { label: MessageKey; description: MessageKey; href: string }[]
    }

export const NAV: NavItem[] = [
  { kind: 'link', label: 'blog', href: '/' },
  { kind: 'link', label: 'secretary', href: 'https://mysecretary.curryxu.com' },
  { kind: 'link', label: 'dailyNews', href: 'https://curryxu.com/news' },
  {
    kind: 'group',
    label: 'download',
    items: [
      {
        label: 'secretary',
        description: 'secretaryTagline',
        href: 'https://curryxu.com/download',
      },
    ],
  },
  { kind: 'link', label: 'account', href: 'https://curryxu.com/account' },
]
