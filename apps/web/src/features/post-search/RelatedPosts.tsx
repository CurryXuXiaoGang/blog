import type { RelatedPost } from '@/lib/api-client'
import { formatDate } from '@/lib/dates'
import { htmlLang } from '@/lib/i18n/lang'
import { T } from '@/lib/i18n/T'
import styles from './search.module.css'

export default function RelatedPosts({ posts }: { posts: RelatedPost[] }) {
  if (posts.length === 0) return null
  return (
    <section className={styles.related} aria-labelledby="related-posts">
      <h2 id="related-posts" className={styles.relatedTitle}>
        <T k="relatedPosts" />
      </h2>
      <ul className={styles.list}>
        {posts.map((post) => (
          <li key={post.slug} className={styles.relatedItem}>
            {/* A plain anchor: every visit asks the server, so unpublishing shows at once. */}
            <a
              className={styles.title}
              href={`/posts/${post.slug}/`}
              lang={htmlLang(post.language)}
            >
              {post.title}
            </a>
            <p className={post.author ? `${styles.meta} ${styles.byline}` : styles.meta}>
              {post.author ? (
                <>
                  {post.author.departed ? (
                    <T k="formerAuthor" />
                  ) : (
                    // The pen name as written: never translated, and in no known language.
                    <a className="author-target" href={`/authors/${post.author.handle}/`}>
                      {post.author.name}
                    </a>
                  )}
                  {' · '}
                  <time dateTime={post.publishedAt}>{formatDate(post.publishedAt)}</time>
                </>
              ) : (
                // Alone, not after an empty slot: the page's inlined data would carry that too.
                <time dateTime={post.publishedAt}>{formatDate(post.publishedAt)}</time>
              )}
            </p>
          </li>
        ))}
      </ul>
    </section>
  )
}
