import { T } from '@/lib/i18n/T'
import styles from './SiteFooter.module.css'

const TERMS_URL = 'https://curryxu.com/legal/terms'
const PRIVACY_URL = 'https://curryxu.com/legal/privacy'

export default function SiteFooter() {
  return (
    <footer className={styles.footer}>
      <div className={styles.inner}>
        <a href={TERMS_URL} className={`${styles.link} tap-target`}>
          <T k="terms" />
        </a>
        <a href={PRIVACY_URL} className={`${styles.link} tap-target`}>
          <T k="privacy" />
        </a>
        <a href="/subscribe" className={`${styles.link} tap-target`}>
          <T k="subscribe" />
        </a>
      </div>
    </footer>
  )
}
