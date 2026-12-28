import { useEffect, useRef, useState } from 'react'
import { ArticleView, renderMarkdown } from '@/features/post-reading'
import type { PostFields } from '@/lib/admin-api'
import { focusHeading } from './useHeading'
import styles from './write.module.css'

type Props = {
  fields: PostFields
  publishedAt: string | null
  /** Counted by the server, so only known for what it has. */
  readingMinutes: number | null
  unsaved: boolean
}

type Rendered = Awaited<ReturnType<typeof renderMarkdown>>

const NOTHING: Rendered = { content: null, toc: [] }

/** The article as readers will see it. Loaded on demand: the renderer is large (design D9). */
export default function Preview({ fields, publishedAt, readingMinutes, unsaved }: Props) {
  const { title, bodyMarkdown } = fields
  const [rendered, setRendered] = useState(NOTHING)
  const article = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let current = true
    void renderMarkdown(bodyMarkdown).then((next) => {
      if (current) setRendered(next)
    })
    return () => {
      current = false
    }
  }, [bodyMarkdown])

  // The button that led here is hidden, unless it was the switch above.
  useEffect(() => focusHeading(article.current!.querySelector('h1'), true), [])

  // On the elements, not in the renderer: readers' links open in the same tab.
  useEffect(() => {
    for (const link of article.current!.querySelectorAll('a')) {
      if (link.getAttribute('href')?.startsWith('#')) {
        link.removeAttribute('target')
        link.removeAttribute('rel')
      } else {
        link.target = '_blank'
        link.rel = 'noopener'
      }
    }
  }, [rendered])

  return (
    <>
      <div className={`${styles.write} ${styles.tip}`}>
        <p className={styles.text}>这是预览，只有你看得到。样子和发布后一样。</p>
        <p role="status" className={styles.text}>
          {unsaved && '尚未保存'}
        </p>
      </div>
      <div ref={article}>
        <ArticleView
          title={title}
          publishedAt={publishedAt}
          updatedAt={null}
          readingMinutes={readingMinutes}
          {...rendered}
        />
      </div>
    </>
  )
}
