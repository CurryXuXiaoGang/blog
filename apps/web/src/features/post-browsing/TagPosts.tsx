import { Pagination, PostList } from '@/features/post-listing'
import type { PostPage } from '@/lib/api-client'
import { T } from '@/lib/i18n/T'
import styles from './browse.module.css'
import ReadFailed from './ReadFailed'

type Props = {
  /** The tag as the API spells it; unknown when the tags could not be read. */
  spelling?: string
  /** The address of the first page of this tag. */
  base: string
  /** The address being looked at. */
  here: string
  page: number
  /** The articles on this page; absent when they could not be read. */
  posts?: PostPage
}

export default function TagPosts({ spelling, base, here, page, posts }: Props) {
  return (
    <div className={styles.page}>
      <h1 className={styles.title}>
        {spelling === undefined ? (
          <T k="tags" />
        ) : (
          <>
            {/* The name ends the heading in both languages and carries its own language. */}
            <T k="tagHeading" v={{ name: '' }} />
            <span lang="zh-CN">{spelling}</span>
          </>
        )}
      </h1>
      <p className={styles.back}>
        <a className={styles.action} href="/tags">
          <T k="allTags" />
        </a>
      </p>
      <div className={styles.card}>
        {!posts ? (
          <ReadFailed href={here} />
        ) : (
          <>
            <PostList posts={posts.items} heading="h2" />
            <Pagination page={page} pages={Math.ceil(posts.total / posts.pageSize)} base={base} />
          </>
        )}
      </div>
    </div>
  )
}
