import type { Metadata } from 'next'
import { headers } from 'next/headers'
import '@/styles/tokens.css'
import './globals.css'
import SiteFooter from '@/components/SiteFooter'
import SiteHeader from '@/components/SiteHeader'
import { AccountEntryProvider } from '@/lib/account/AccountEntryProvider'
import { LanguageProvider } from '@/lib/i18n/LanguageProvider'
import { FIXED_HEADER, htmlLang } from '@/lib/i18n/lang'
import { requestLang } from '@/lib/i18n/server'
import { T } from '@/lib/i18n/T'

export const metadata: Metadata = {
  title: 'curryxu',
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const lang = await requestLang()
  const fixed = (await headers()).has(FIXED_HEADER)
  const authUrl = process.env['AUTH_SERVICE_URL'] ?? 'https://curryxu.com'

  return (
    <html lang={htmlLang(fixed ? 'zh' : lang)}>
      <body>
        {/* The preference, not the forced language: leaving /write brings it back. */}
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
