import type { PostDetail } from '@/lib/api-client'
import { formatDate } from '@/lib/dates'
import PostNav from './PostNav'
import styles from './post.module.css'
import { renderMarkdown } from './renderMarkdown'
import Toc from './Toc'

export default async function Article({ post }: { post: PostDetail }) {
  const { content, toc } = await renderMarkdown(post.bodyMarkdown)
  const published = formatDate(post.publishedAt)
  // YYYY-MM-DD strings sort like the dates they name.
  const updated = formatDate(post.updatedAt)

  return (
    <article className={styles.article}>
      <header className={styles.header}>
        <h1 className={styles.title}>{post.title}</h1>
        <p className={styles.meta}>
          发布 <time dateTime={post.publishedAt}>{published}</time>
          {updated > published && (
            <>
              {' · 更新 '}
              <time dateTime={post.updatedAt}>{updated}</time>
            </>
          )}
          {` · 约 ${post.readingMinutes} 分钟读完`}
        </p>
      </header>
      {toc.length >= 3 && (
        <>
          {/* Two copies, one per width; the stylesheet hides the other, so no script. */}
          <details className={`${styles.card} ${styles.tocInline}`}>
            <summary className={styles.tocTitle}>目录</summary>
            <Toc items={toc} />
          </details>
          <nav className={`${styles.card} ${styles.tocAside}`} aria-label="目录">
            <p className={styles.tocTitle}>目录</p>
            <Toc items={toc} />
          </nav>
        </>
      )}
      <div className={styles.body} data-post-body>
        {content}
      </div>
      <PostNav previous={post.previous} next={post.next} />
    </article>
  )
}
