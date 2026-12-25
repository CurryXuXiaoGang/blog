import type { Metadata } from 'next'
import '@/styles/tokens.css'
import './globals.css'
import SiteHeader, { navLinkClassName } from '@/components/SiteHeader'
import { AccountEntry } from '@/features/account'

export const metadata: Metadata = {
  title: 'curryxu',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>
        <a href="#main" className="skip-link">
          跳到正文
        </a>
        {/* app layer may import features/; passes AccountEntry as a slot so components/ stays clean (D11). */}
        <SiteHeader>
          <AccountEntry className={navLinkClassName} />
        </SiteHeader>
        <main id="main">{children}</main>
      </body>
    </html>
  )
}
