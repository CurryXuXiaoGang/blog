import type { ReactNode } from 'react'
import { formatDate } from '@/lib/dates'
import { htmlLang, type Lang } from '@/lib/i18n/lang'
import { LabelledNav } from '@/lib/i18n/LabelledNav'
import { T } from '@/lib/i18n/T'
import { AuthorCard, AuthorName, type CardAuthor } from './AuthorCard'
import styles from './post.module.css'
import type { TocItem } from './renderMarkdown'
import Toc from './Toc'

type Props = {
  /** The language of what the author wrote; the tags and the interface keep their own. */
  language?: Lang
  title: string
  publishedAt: string | null
  updatedAt: string | null
  readingMinutes: number | null
  tags: string[]
  /** Off in the preview: the author would leave the editor. */
  linkTags?: boolean
  /** The rendered body, with its table of contents. */
  content: ReactNode
  toc: TocItem[]
  /** Absent in the preview, and wherever the API names nobody. */
  author?: CardAuthor | null
  /** Ends the line with the date. */
  stats?: ReactNode
  /** The action buttons, first in the article (design D13). Absent in the preview. */
  rail?: ReactNode
  /** Comes after the body. */
  children?: ReactNode
}

/** How an article looks, on its own page and in the preview; whatever is null is not shown. */
export default function ArticleView(props: Props) {
  const { title, publishedAt, updatedAt, readingMinutes, content, toc, children } = props
  const { tags, linkTags, language = 'zh', author, stats, rail } = props
  const published = publishedAt && formatDate(publishedAt)
  const updated = updatedAt && formatDate(updatedAt)
  const minutes = readingMinutes !== null && <T k="readingMinutes" v={{ n: readingMinutes }} />

  const byline = author && <AuthorName author={author} />
  const hasToc = toc.length >= 3

  return (
    // The rail stands outside the column, and stops where the article does.
    <article className={rail ? styles.page : undefined}>
      {rail}
      <div className={styles.article}>
        {/* Comes before the body, and sits to its right on a desktop. What it holds has a second
            copy for narrower screens; the stylesheet hides the other, so no script. */}
        {(author || hasToc) && (
          <div className={styles.side}>
            {author && <AuthorCard author={author} id="about-author-side" />}
            {hasToc && (
              <LabelledNav k="contents" className={styles.card}>
                <p className={styles.tocTitle}>
                  <T k="contents" />
                </p>
                <Toc items={toc} language={language} />
              </LabelledNav>
            )}
          </div>
        )}
        <div className={styles.sheet}>
          <header className={styles.header}>
            {/* The author's words, never translated. */}
            <h1 className={styles.title} lang={htmlLang(language)}>
              {title}
            </h1>
            {(byline || publishedAt || minutes || stats) && (
              <p className={styles.meta}>
                {byline}
                {byline && (publishedAt || minutes) && ' · '}
                {publishedAt && (
                  <>
                    <T k="published" /> <time dateTime={publishedAt}>{published}</time>
                  </>
                )}
                {/* YYYY-MM-DD strings sort like the dates they name. */}
                {updatedAt && published && updated && updated > published && (
                  <>
                    {' · '}
                    <T k="updated" /> <time dateTime={updatedAt}>{updated}</time>
                  </>
                )}
                {minutes && publishedAt && ' · '}
                {minutes}
                {stats && (byline || publishedAt || minutes) && ' · '}
                {stats}
              </p>
            )}
            {tags.length > 0 && (
              <ul className={styles.tags} lang="zh-CN">
                {tags.map((name) => (
                  <li key={name}>
                    {linkTags ? (
                      <a className={styles.tag} href={`/tags?${new URLSearchParams({ name })}`}>
                        {name}
                      </a>
                    ) : (
                      <span className={styles.tag}>{name}</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </header>
          {hasToc && (
            <details className={`${styles.card} ${styles.tocInline}`}>
              <summary className={styles.tocTitle}>
                <T k="contents" />
              </summary>
              <Toc items={toc} language={language} />
            </details>
          )}
          <div className={styles.body} data-post-body lang={htmlLang(language)}>
            {content}
          </div>
        </div>
        {author && <AuthorCard author={author} id="about-author" className={styles.about} />}
        {children}
      </div>
    </article>
  )
}
