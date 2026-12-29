import type { Metadata } from 'next'
import { headers } from 'next/headers'
import '@/styles/tokens.css'
import './globals.css'
import SiteFooter from '@/components/SiteFooter'
import SiteHeader from '@/components/SiteHeader'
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

  return (
    <html lang={htmlLang(fixed ? 'zh' : lang)}>
      <body>
        {/* The preference, not the forced language: leaving /write brings it back. */}
        <LanguageProvider initialLang={lang}>
          <a href="#main" className="skip-link">
            <T k="skipToContent" />
          </a>
          <SiteHeader />
          <main id="main">{children}</main>
          <SiteFooter />
        </LanguageProvider>
      </body>
    </html>
  )
}
