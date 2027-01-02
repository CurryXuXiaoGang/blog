import Link from 'next/link'
import type { MonthCount, PostPage } from '@/lib/api-client'
import { T } from '@/lib/i18n/T'
import styles from './browse.module.css'
import MonthIndex, { MonthName } from './MonthIndex'
import PostCardBody from './PostCardBody'
import ReadFailed from './ReadFailed'

type Props = {
  /** The address being looked at. */
  here: string
} & (
  | { months?: undefined }
  | { months: MonthCount[]; month?: undefined }
  | {
      months: MonthCount[]
      /** The month shown, one of `months`. */
      month: string
      page: number
      /** The articles on this page; absent when they could not be read. */
      posts?: PostPage
    }
)

/** No `months` means they could not be read; no `month` means there is none yet. */
export default function Archive(props: Props) {
  const { here, months } = props
  const title = (
    <h1 className={styles.title}>
      <T k="archive" />
    </h1>
  )
  if (!months || props.month === undefined) {
    return (
      <div className={styles.page}>
        {title}
        <div className={`${styles.card} ${styles.index}`}>
          {!months ? (
            <ReadFailed href={here} />
          ) : (
            <div className={styles.notice}>
              <p className={`${styles.status} ${styles.empty}`}>
                <T k="noPosts" />
              </p>
              <Link className={styles.action} href="/">
                <T k="backHome" />
              </Link>
            </div>
          )}
        </div>
      </div>
    )
  }
  const { month, page, posts } = props
  return (
    <div className={`${styles.page} ${styles.archive}`}>
      {title}
      {/* Before the list, so that a narrow screen shows the months on top. */}
      <div className={`${styles.card} ${styles.aside}`}>
        <MonthIndex months={months} current={month} />
      </div>
      <section className={`${styles.card} ${styles.main}`} aria-labelledby="month">
        <h2 id="month" className={styles.cardTitle}>
          <MonthName month={month} />
        </h2>
        <PostCardBody
          posts={posts}
          heading="h3"
          withDate
          page={page}
          base={`/archive?month=${month}`}
          here={here}
        />
      </section>
    </div>
  )
}
