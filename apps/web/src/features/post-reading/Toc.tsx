import type { TocItem } from './renderMarkdown'
import styles from './post.module.css'

export default function Toc({ items }: { items: TocItem[] }) {
  return (
    <ul className={styles.tocList} lang="zh-CN">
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
