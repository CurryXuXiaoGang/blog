import type { Metadata } from 'next'
import { CopyButton } from '@/features/post-reading'
import { DocumentTitle } from '@/lib/i18n/DocumentTitle'
import { translate } from '@/lib/i18n/messages'
import { requestLang } from '@/lib/i18n/server'
import { T } from '@/lib/i18n/T'
import { feedAlternates, pageMetadata, siteUrl } from '@/lib/page-metadata'
import { subscribeText } from './messages'
import styles from './subscribe.module.css'
import { SubscribeText } from './SubscribeText'

export async function generateMetadata(): Promise<Metadata> {
  const lang = await requestLang()
  return pageMetadata({
    title: translate(lang, 'subscribeTitle'),
    ogTitle: translate(lang, 'subscribe'),
    description: subscribeText(lang, 'subscribeDescription'),
    url: `${siteUrl()}/subscribe`,
    lang,
  })
}

export default function SubscribePage() {
  const address = feedAlternates()['application/atom+xml']
  return (
    <div className={styles.page}>
      <DocumentTitle k="subscribeTitle" />
      <h1 className={styles.title}>
        <T k="subscribe" />
      </h1>
      <p className={styles.text}>
        <SubscribeText k="subscribeHelp" />
      </p>
      <div className={styles.label}>
        <SubscribeText k="feedAddress" />
      </div>
      <div className={styles.box}>
        <code className={styles.address}>{address}</code>
        <div className={styles.copy}>
          <CopyButton code={address} />
        </div>
      </div>
      <a href="/feed.xml" className={styles.open}>
        <SubscribeText k="openFeed" />
      </a>
    </div>
  )
}
