import { htmlLang, type Lang } from '@/lib/i18n/lang'
import type { TocItem } from './renderMarkdown'
import styles from './post.module.css'

type Props = { items: TocItem[]; language: Lang }

export default function Toc({ items, language }: Props) {
  return (
    <ul className={styles.tocList} lang={htmlLang(language)}>
      {items.map((item) => (
        <li key={item.id} className={item.depth === 3 ? styles.tocSub : undefined}>
          <a className={styles.tocItem} href={`#${encodeURIComponent(item.id)}`}>
            {item.text}
          </a>
        </li>
      ))}
    </ul>
  )
}
