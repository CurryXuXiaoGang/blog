import type { Metadata } from 'next'
import { Guidelines, openWritingText } from '@/features/open-writing'
import { requestLang } from '@/lib/i18n/server'

// src/proxy.ts answers 404 for this address while open writing is off.
export async function generateMetadata(): Promise<Metadata> {
  return {
    title: `${openWritingText(await requestLang(), 'guidelinesTitle')} · curryxu`,
    robots: { index: false, follow: false },
  }
}

export default function GuidelinesPage() {
  return <Guidelines />
}
