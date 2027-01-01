import type { ReactNode } from 'react'
import { apiOptions } from '@/lib/api'
import { getAuthor, type PostDetail } from '@/lib/api-client'
import { logReadFailure } from '@/lib/read-failure'
import ArticleView from './ArticleView'
import PostNav from './PostNav'
import { renderArticle } from './renderArticle'

type Props = {
  post: PostDetail
  /** Ends the line with the date. */
  stats?: ReactNode
  /** The action buttons; they come before the title. */
  rail?: ReactNode
  /** Comes between the body and the previous and next posts. */
  related?: ReactNode
}

/** The byline with the bio that 「关于作者」 shows; a bio that cannot be read is left empty. */
async function readAuthor({ slug, author }: PostDetail) {
  // An API from before bylines sends none, during a release or after a rollback.
  if (!author) return null
  // Someone who left has no profile to read.
  if (author.departed || author.handle === null) return { ...author, bio: '' }
  const { data, response, error } = await getAuthor({
    ...apiOptions(),
    path: { handle: author.handle },
    // Extra to the article, as the related posts are.
    signal: AbortSignal.timeout(1000),
  })
  if (!data) logReadFailure('author', { response, error }, slug)
  return { ...author, bio: data?.bio ?? '' }
}

export default async function Article({ post, stats, rail, related }: Props) {
  const { language, title, publishedAt, updatedAt, readingMinutes, previous, next } = post
  const [{ content, toc }, author] = await Promise.all([
    renderArticle(post.bodyMarkdown, language ?? 'zh', post.guest ?? false),
    readAuthor(post),
  ])
  return (
    <ArticleView
      {...{ language, title, publishedAt, updatedAt, readingMinutes }}
      // An API from before tags sends none, during a release or after a rollback.
      tags={post.tags ?? []}
      linkTags
      {...{ content, toc, author, stats, rail }}
    >
      {related}
      <PostNav previous={previous} next={next} />
    </ArticleView>
  )
}
