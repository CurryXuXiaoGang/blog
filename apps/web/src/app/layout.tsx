import type { Metadata } from 'next'
import '@/styles/tokens.css'
import './globals.css'
import SiteFooter from '@/components/SiteFooter'
import SiteHeader from '@/components/SiteHeader'
import { AccountEntryProvider } from '@/lib/account/AccountEntryProvider'
import { LanguageProvider } from '@/lib/i18n/LanguageProvider'
import { htmlLang } from '@/lib/i18n/lang'
import { requestLang } from '@/lib/i18n/server'
import { T } from '@/lib/i18n/T'
import { feedAlternates, siteUrl } from '@/lib/page-metadata'

export function generateMetadata(): Metadata {
  return {
    title: 'curryxu',
    metadataBase: new URL(siteUrl()),
    // For the pages that set no `alternates` of their own.
    alternates: { types: feedAlternates() },
  }
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const lang = await requestLang()
  const authUrl = process.env['AUTH_SERVICE_URL'] ?? 'https://curryxu.com'

  return (
    <html lang={htmlLang(lang)}>
      <body>
        <LanguageProvider initialLang={lang}>
          <AccountEntryProvider authUrl={authUrl}>
            <a href="#main" className="skip-link">
              <T k="skipToContent" />
            </a>
            <SiteHeader />
            <main id="main">{children}</main>
            <SiteFooter />
          </AccountEntryProvider>
        </LanguageProvider>
      </body>
    </html>
  )
}
