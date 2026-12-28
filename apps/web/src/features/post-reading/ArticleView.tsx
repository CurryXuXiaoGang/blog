import type { ReactNode } from 'react'
import { formatDate } from '@/lib/dates'
import styles from './post.module.css'
import type { TocItem } from './renderMarkdown'
import Toc from './Toc'

type Props = {
  title: string
  publishedAt: string | null
  updatedAt: string | null
  readingMinutes: number | null
  /** The rendered body, with its table of contents. */
  content: ReactNode
  toc: TocItem[]
  /** Comes after the body. */
  children?: ReactNode
}

/** How an article looks, on its own page and in the preview; whatever is null is not shown. */
export default function ArticleView(props: Props) {
  const { title, publishedAt, updatedAt, readingMinutes, content, toc, children } = props
  const published = publishedAt && formatDate(publishedAt)
  const updated = updatedAt && formatDate(updatedAt)
  const minutes = readingMinutes !== null && `约 ${readingMinutes} 分钟读完`

  return (
    <article className={styles.article}>
      <header className={styles.header}>
        <h1 className={styles.title}>{title}</h1>
        {(publishedAt || minutes) && (
          <p className={styles.meta}>
            {publishedAt && (
              <>
                发布 <time dateTime={publishedAt}>{published}</time>
              </>
            )}
            {/* YYYY-MM-DD strings sort like the dates they name. */}
            {updatedAt && published && updated && updated > published && (
              <>
                {' · 更新 '}
                <time dateTime={updatedAt}>{updated}</time>
              </>
            )}
            {minutes && (publishedAt ? ` · ${minutes}` : minutes)}
          </p>
        )}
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
      {children}
    </article>
  )
}
