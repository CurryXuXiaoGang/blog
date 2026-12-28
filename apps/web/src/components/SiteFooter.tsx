import styles from './SiteFooter.module.css'

const TERMS_URL = 'https://curryxu.com/legal/terms'
const PRIVACY_URL = 'https://curryxu.com/legal/privacy'

export default function SiteFooter() {
  return (
    <footer className={styles.footer}>
      <div className={styles.inner}>
        <a href={TERMS_URL} className={`${styles.link} tap-target`}>
          用户协议
        </a>
        <a href={PRIVACY_URL} className={`${styles.link} tap-target`}>
          隐私政策
        </a>
      </div>
    </footer>
  )
}
