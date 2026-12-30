import { useId } from 'react'
import type { RelatedPost } from '@/lib/api-client'
import { formatDate } from '@/lib/dates'
import { T } from '@/lib/i18n/T'
import styles from './search.module.css'

export default function RelatedPosts({ posts }: { posts: RelatedPost[] }) {
  // Not a fixed name: the article's own headings have ids made from their words.
  const id = useId()
  if (posts.length === 0) return null
  return (
    <section className={styles.related} aria-labelledby={id}>
      <h2 id={id} className={styles.relatedTitle}>
        <T k="relatedPosts" />
      </h2>
      <ul className={styles.list}>
        {posts.map((post) => (
          <li key={post.slug} className={styles.relatedItem}>
            {/* A plain anchor: every visit asks the server, so unpublishing shows at once. */}
            <a className={styles.title} href={`/posts/${post.slug}/`} lang="zh-CN">
              {post.title}
            </a>
            <p className={styles.meta}>
              <time dateTime={post.publishedAt}>{formatDate(post.publishedAt)}</time>
            </p>
          </li>
        ))}
      </ul>
    </section>
  )
}
