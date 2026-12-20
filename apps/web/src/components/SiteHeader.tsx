import Link from 'next/link'
import styles from './SiteHeader.module.css'

export default function SiteHeader() {
  return (
    <header className={styles.header}>
      <Link href="/" className={styles.siteName}>
        curryxu
      </Link>
      <nav aria-label="主导航" className={styles.nav}>
        <Link href="/" className={styles.navLink}>
          首页
        </Link>
      </nav>
    </header>
  )
}
