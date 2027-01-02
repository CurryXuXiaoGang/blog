import type { ReactNode } from 'react'
import { formatDate } from '@/lib/dates'
import { htmlLang, type Lang } from '@/lib/i18n/lang'
import { LabelledNav } from '@/lib/i18n/LabelledNav'
import { T } from '@/lib/i18n/T'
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
  author?: { name: string; handle: string | null; departed?: boolean; bio: string } | null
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

  // A plain anchor, like the other links of an article; the pen name is never translated.
  // Someone who left has no pen name and no page: the site says so.
  const byline =
    author &&
    (author.departed ? (
      <T k="formerAuthor" />
    ) : (
      <a className={`${styles.author} author-target`} href={`/authors/${author.handle}/`}>
        {author.name}
      </a>
    ))

  return (
    // The rail stands outside the column, and stops where the article does.
    <article className={rail ? styles.page : undefined}>
      {rail}
      <div className={styles.article}>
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
          {toc.length >= 3 && (
            // Two copies, one per width; the stylesheet hides the other, so no script.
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
        {/* Sits to the right on a desktop: after the body here, so that Tab goes left to right. */}
        {toc.length >= 3 && (
          <LabelledNav k="contents" className={`${styles.card} ${styles.tocAside}`}>
            <p className={styles.tocTitle}>
              <T k="contents" />
            </p>
            <Toc items={toc} language={language} />
          </LabelledNav>
        )}
        {author && (
          <section className={styles.about} aria-labelledby="about-author">
            <h2 id="about-author" className={styles.aboutTitle}>
              <T k="aboutAuthor" />
            </h2>
            <p className={styles.bio}>{byline}</p>
            {author.bio && <p className={styles.bio}>{author.bio}</p>}
          </section>
        )}
        {children}
      </div>
    </article>
  )
}
