import type { Category } from '@/lib/categories'
import { T } from '@/lib/i18n/T'
import CategoryNav from './CategoryNav'
import styles from './HomeLayout.module.css'
import list from './PostList.module.css'

type Props = {
  current: Category | 'ranking' | null
  /** The categories start with the ranking. */
  ranking?: boolean
  /** At the right of the title, before the search form; only the home page has one. */
  action?: React.ReactNode
  search: React.ReactNode
  /** Left out where the list has no name that may be said. */
  heading?: React.ReactNode
  /** The orders of the list, at the top of its card. */
  tabs?: React.ReactNode
  /** The heading is for screen readers only: the card opens with something else. */
  quietHeading?: boolean
  children: React.ReactNode
}

/** The frame of a list of posts: title and search, the categories, then the card of the list. */
export default function ListingLayout(props: Props) {
  const { current, ranking, action, search, heading, tabs, quietHeading, children } = props
  const title = heading && (
    <h2 id="latest-posts" className={quietHeading ? list.srOnly : styles.listTitle}>
      {heading}
    </h2>
  )
  return (
    <div className={styles.home}>
      <div className={styles.titleRow}>
        <h1 className={styles.title}>
          <T k="blog" />
        </h1>
        {action}
        {search}
      </div>
      <CategoryNav current={current} ranking={ranking} />
      <section className={styles.card} aria-labelledby={heading ? 'latest-posts' : undefined}>
        {quietHeading || !heading ? title : <div className={styles.listHead}>{title}</div>}
        {tabs}
        {children}
      </section>
    </div>
  )
}
