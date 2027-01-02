import type { ReactNode } from 'react'
import type { PostTag } from '@/features/post-listing'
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
  /** Handed in: through its index, every script of the lists would come to the article page. */
  Tag: typeof PostTag
  /** Off in the preview: the author would leave the editor. */
  linkTags?: boolean
  /** The rendered body, with its table of contents. */
  content: ReactNode
  toc: TocItem[]
  /** Absent in the preview, and wherever the API names nobody. */
  author?: CardAuthor | null
  /** The follow button, in both copies of the author card. */
  follow?: ReactNode
  /** Stands between the dates and the reading time. */
  stats?: ReactNode
  /** The action buttons, first in the article (design D13). Absent in the preview. */
  rail?: ReactNode
  /** Comes after the body. */
  children?: ReactNode
}

/** How an article looks, on its own page and in the preview; whatever is null is not shown. */
export default function ArticleView(props: Props) {
  const { title, publishedAt, updatedAt, readingMinutes, content, toc, children } = props
  const { tags, Tag, linkTags, language = 'zh', author, follow, stats, rail } = props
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
        <div className={styles.sheet}>
          <header className={styles.header}>
            {/* The author's words, never translated. */}
            <h1 className={styles.title} lang={htmlLang(language)}>
              {title}
            </h1>
            {(byline || publishedAt || minutes || stats || tags.length > 0) && (
              <div className={styles.meta}>
                {byline}
                {publishedAt && (
                  <span>
                    {/* The date says what it is to the eye; a screen reader is told. */}
                    <span className={styles.srOnly}>
                      <T k="published" />{' '}
                    </span>
                    <time dateTime={publishedAt}>{published}</time>
                  </span>
                )}
                {/* YYYY-MM-DD strings sort like the dates they name. */}
                {updatedAt && published && updated && updated > published && (
                  <span>
                    <T k="updated" /> <time dateTime={updatedAt}>{updated}</time>
                  </span>
                )}
                {stats}
                {minutes && (
                  <span>
                    <svg
                      className={styles.clock}
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <circle cx="12" cy="12" r="9" />
                      <path d="M12 7v5l3.2 2" />
                    </svg>
                    {minutes}
                  </span>
                )}
                {tags.length > 0 && (
                  <ul className={styles.tags} lang="zh-CN">
                    {tags.map((name) => (
                      <li key={name}>
                        <Tag name={name} linked={linkTags ?? false} />
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </header>
          {hasToc && (
            <Toc
              items={toc}
              language={language}
              at="inline"
              className={`${styles.card} ${styles.tocInline}`}
            />
          )}
          <div className={styles.body} data-post-body lang={htmlLang(language)}>
            {content}
          </div>
        </div>
        {/* After the body for the keyboard, and to its right on a desktop. What it holds has a
            second copy for narrower screens; the stylesheet hides the other, so no script. */}
        {(author || hasToc) && (
          <div className={styles.side}>
            {author && <AuthorCard author={author} id="about-author-side" follow={follow} />}
            {hasToc && (
              <LabelledNav
                k="contents"
                className={`${styles.card} ${styles.tocAside}`}
                data-toc-scroll=""
              >
                <Toc items={toc} language={language} at="aside" />
              </LabelledNav>
            )}
          </div>
        )}
        {author && (
          <AuthorCard author={author} id="about-author" follow={follow} className={styles.about} />
        )}
        {children}
      </div>
    </article>
  )
}
