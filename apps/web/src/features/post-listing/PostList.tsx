import type { PostSummary } from '@/lib/api-client'
import { formatDate } from '@/lib/dates'
import { T } from '@/lib/i18n/T'
import styles from './PostList.module.css'

export default function PostList({ posts }: { posts: PostSummary[] }) {
  return (
    <ul className={styles.list}>
      {posts.map((post) => (
        <li key={post.slug} className={styles.item}>
          {/* The author's words, never translated. */}
          <h3 className={styles.heading} lang="zh-CN">
            {/* A plain anchor: every visit asks the server, so unpublishing shows at once. */}
            <a className={styles.titleLink} href={`/posts/${post.slug}/`}>
              {post.title}
            </a>
          </h3>
          <p className={styles.summary} lang="zh-CN">
            {post.summary}
          </p>
          <p className={styles.meta}>
            <time dateTime={post.publishedAt}>{formatDate(post.publishedAt)}</time>
            {' · '}
            <T k="readingMinutes" v={{ n: post.readingMinutes }} />
          </p>
        </li>
      ))}
    </ul>
  )
}
