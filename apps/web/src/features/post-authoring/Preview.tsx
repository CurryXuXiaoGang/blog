import { useContext, useEffect, useRef, useState, type SyntheticEvent } from 'react'
import { PostTag } from '@/features/post-listing'
import { ArticleView, renderMarkdown } from '@/features/post-reading'
import { createAdminApi, type PostFields } from '@/lib/admin-api'
import type { Lang } from '@/lib/i18n/lang'
import { IsOwner } from './isOwner'
import { focusHeading } from './useHeading'
import { useWriteText } from './useWriteText'
import styles from './write.module.css'

type Props = {
  fields: PostFields
  language?: Lang
  publishedAt: string | null
  /** Counted by the server, so only known for what it has. */
  readingMinutes: number | null
  unsaved: boolean
  authUrl: string
}

type Rendered = Awaited<ReturnType<typeof renderMarkdown>>

const NOTHING: Rendered = { content: null, toc: [] }

const AUTHOR_IMAGES = '/api/v1/admin/media/'
const PUBLIC_IMAGE = /^\/media\/([0-9a-f]{32})-\d+x\d+\.(jpg|png|webp|gif)$/

/** Readers get only published images; the author reads each of theirs by its id (design D4). */
function asAuthor(src: string) {
  const id = PUBLIC_IMAGE.exec(src)?.[1]
  if (!id) return src
  return `${AUTHOR_IMAGES}${id.replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-')}/content`
}

/** The article as readers will see it. Loaded on demand: the renderer is large (design D9). */
export default function Preview(props: Props) {
  const { fields, language, publishedAt, readingMinutes, unsaved, authUrl } = props
  const { title, bodyMarkdown } = fields
  const [rendered, setRendered] = useState(NOTHING)
  const article = useRef<HTMLDivElement>(null)
  const t = useWriteText()
  // Anyone else's post is shown to readers with the limits for guests, and so is their preview.
  const guest = !useContext(IsOwner)

  useEffect(() => {
    let current = true
    void renderMarkdown(bodyMarkdown, { imageSrc: asAuthor, language, guest }).then((next) => {
      if (current) setRendered(next)
    })
    return () => {
      current = false
    }
  }, [bodyMarkdown, language, guest])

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
        // Added to what the renderer put there, which for a guest's post says more.
        link.relList.add('noopener')
      }
    }
  }, [rendered])

  /**
   * An image does not say why it failed, so ask. An expired login is renewed, and the image
   * loaded once more; if it still fails, its description stands there.
   */
  async function retryImage({ target }: SyntheticEvent) {
    if (!(target instanceof HTMLImageElement)) return
    const src = target.getAttribute('src')
    if (!src?.startsWith(AUTHOR_IMAGES) || target.dataset.retried === src) return
    target.dataset.retried = src
    // Also true without a renewal here, when another image has just had the login renewed.
    const readable = await createAdminApi(authUrl).imageReadable(src)
    // The body may have changed while we asked, and this element may show another image now.
    if (readable && target.getAttribute('src') === src) target.src = src
  }

  return (
    <>
      <div className={`${styles.write} ${styles.tip}`}>
        <p className={styles.text}>{t('previewNote')}</p>
        <p role="status" className={styles.text}>
          {unsaved && t('notSaved')}
        </p>
      </div>
      <div ref={article} className={styles.preview} onErrorCapture={retryImage}>
        <ArticleView
          language={language}
          title={title}
          publishedAt={publishedAt}
          updatedAt={null}
          readingMinutes={readingMinutes}
          tags={fields.tags}
          Tag={PostTag}
          {...rendered}
        />
      </div>
    </>
  )
}
