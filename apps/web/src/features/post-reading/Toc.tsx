import { htmlLang, type Lang } from '@/lib/i18n/lang'
import { T } from '@/lib/i18n/T'
import type { TocItem } from './renderMarkdown'
import styles from './post.module.css'

type Props = {
  items: TocItem[]
  language: Lang
  /** Beside the article, where it starts open, or before the body, where it starts closed. */
  at: 'aside' | 'inline'
  className?: string
}

/** Opens and closes without a script; the stylesheet shows the word for what a press would do. */
export default function Toc({ items, language, at, className }: Props) {
  return (
    <details className={className} data-toc={at} open={at === 'aside'}>
      <summary className={styles.tocTitle}>
        <span>
          <T k="contents" />
        </span>
        <span className={styles.tocHide}>
          <T k="hideToc" />
        </span>
        <span className={styles.tocShow}>
          <T k="showToc" />
        </span>
      </summary>
      <ul className={styles.tocList} lang={htmlLang(language)}>
        {items.map((item) => (
          <li key={item.id} className={item.depth === 3 ? styles.tocSub : undefined}>
            <a className={styles.tocItem} href={`#${encodeURIComponent(item.id)}`}>
              {item.text}
            </a>
          </li>
        ))}
      </ul>
    </details>
  )
}
