import Link from 'next/link'
import styles from './SiteHeader.module.css'

const ACCOUNT_URL = 'https://curryxu.com/account'

export default function SiteHeader() {
  return (
    <header className={styles.header}>
      <div className={styles.inner}>
        <Link href="/" className={styles.siteName}>
          curryxu
        </Link>
        <nav aria-label="主导航" className={styles.nav}>
          <Link href="/" className={`${styles.navLink} tap-target`}>
            首页
          </Link>
          <a href={ACCOUNT_URL} className={`${styles.navLink} tap-target`}>
            账号
          </a>
        </nav>
      </div>
    </header>
  )
}
