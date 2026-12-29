import styles from './SiteHeader.module.css'
import SiteNav from './SiteNav'

const HOME_URL = 'https://curryxu.com/'

export default function SiteHeader() {
  return (
    <header className={styles.header}>
      <div className={styles.inner}>
        <a href={HOME_URL} className={`${styles.siteName} tap-target`}>
          curryxu
        </a>
        <SiteNav />
      </div>
    </header>
  )
}
