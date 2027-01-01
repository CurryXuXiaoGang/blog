import type { Category } from '@/lib/categories'
import { T } from '@/lib/i18n/T'
import CategoryNav from './CategoryNav'
import styles from './HomeLayout.module.css'

type Props = {
  current: Category | null
  /** At the right of the title, before the search form; only the home page has one. */
  action?: React.ReactNode
  search: React.ReactNode
  heading: React.ReactNode
  children: React.ReactNode
}

/** The frame of a list of posts: title and search, the categories, then the card of the list. */
export default function ListingLayout({ current, action, search, heading, children }: Props) {
  return (
    <div className={styles.home}>
      <div className={styles.titleRow}>
        <h1 className={styles.title}>
          <T k="blog" />
        </h1>
        {action}
        {search}
      </div>
      <CategoryNav current={current} />
      <section className={styles.card} aria-labelledby="latest-posts">
        <div className={styles.listHead}>
          <h2 id="latest-posts" className={styles.listTitle}>
            {heading}
          </h2>
        </div>
        {children}
      </section>
    </div>
  )
}
