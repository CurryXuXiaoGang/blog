'use client'

import { useEffect, useLayoutEffect, useRef, useState, type SyntheticEvent } from 'react'
import { PostTag } from '@/features/post-listing'
import { ArticleView, renderMarkdown } from '@/features/post-reading'
import { writeStyles } from '@/features/post-authoring'
import { createAdminApi, type SubmittedPost } from '@/lib/admin-api'
import own from './blog-admin.module.css'
import { useAdminText } from './useAdminText'

type Rendered = Awaited<ReturnType<typeof renderMarkdown>>

const UPLOADED = /^\/media\/([0-9a-f]{8})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{12})-/

type Props = {
  detail: SubmittedPost
  authUrl: string
  /** Told once the post stands on the page: nothing is approved unseen. */
  onShown(): void
}

/**
 * The submission as readers would see it. All of it is a stranger's words: titles and tags are
 * text, and the body goes through the renderer of the public pages with the limits for guests.
 */
export default function ReviewedPost({ detail, authUrl, onShown }: Props) {
  const { submissionId, bodyMarkdown, language } = detail
  const [rendered, setRendered] = useState<Rendered | 'failed' | null>(null)
  const article = useRef<HTMLDivElement>(null)
  const t = useAdminText()

  useEffect(() => {
    let current = true
    // Readers get only published images; the site owner reads these through the submission.
    const imageSrc = (src: string) => {
      const id = UPLOADED.exec(src)?.slice(1).join('-')
      return id ? `/api/v1/admin/reviews/${submissionId}/images/${id}` : src
    }
    renderMarkdown(bodyMarkdown, { guest: true, language, imageSrc }).then(
      (next) => {
        if (!current) return
        setRendered(next)
        onShown()
      },
      () => current && setRendered('failed'),
    )
    return () => {
      current = false
    }
  }, [submissionId, bodyMarkdown, language, onShown])

  // Before anything can be clicked: a link must not take the site owner off this page.
  useLayoutEffect(() => {
    for (const link of article.current?.querySelectorAll('a') ?? []) {
      if (link.getAttribute('href')?.startsWith('#')) continue
      link.target = '_blank'
      link.relList.add('noopener', 'noreferrer')
    }
  }, [rendered])

  /** An image does not say why it failed: renews an expired login and loads it once more. */
  async function retryImage({ target }: SyntheticEvent) {
    if (!(target instanceof HTMLImageElement)) return
    const src = target.getAttribute('src')
    if (!src?.startsWith('/api/') || target.dataset.retried === src) return
    target.dataset.retried = src
    if (await createAdminApi(authUrl).imageReadable(src)) target.src = src
  }

  if (rendered === null || rendered === 'failed') {
    return (
      <p role="status" className={writeStyles.text}>
        {t(rendered ? 'previewFailed' : 'previewLoading')}
      </p>
    )
  }
  return (
    <div
      ref={article}
      className={`${writeStyles.preview} ${own.reviewed}`}
      onErrorCapture={retryImage}
    >
      <ArticleView
        language={language}
        title={detail.title}
        publishedAt={null}
        updatedAt={null}
        readingMinutes={detail.readingMinutes}
        tags={detail.tags}
        Tag={PostTag}
        content={rendered.content}
        toc={rendered.toc}
      />
    </div>
  )
}
