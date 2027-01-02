import type { ReactNode } from 'react'
import type { PostTag } from '@/features/post-listing'
import { apiOptions } from '@/lib/api'
import { getAuthor, type PostDetail } from '@/lib/api-client'
import { logReadFailure } from '@/lib/read-failure'
import ArticleView from './ArticleView'
import type { CardAuthor } from './AuthorCard'
import PostNav from './PostNav'
import { renderArticle } from './renderArticle'
import TocFollow from './TocFollow'

type Props = {
  post: PostDetail
  Tag: typeof PostTag
  /** Draws the follow button; asked only for an author who can be followed. */
  follow?: (handle: string) => ReactNode
  /** Stands between the dates and the reading time. */
  stats?: ReactNode
  /** The action buttons; they come before the title. */
  rail?: ReactNode
  /** Comes between the body and the previous and next posts. */
  related?: ReactNode
}

/** The first character as a reader sees it, a joined emoji included; Latin letters in capitals. */
function initialOf(name: string): string | undefined {
  const first = [...new Intl.Segmenter().segment(name)][0]?.segment
  return first && /\p{Script=Latin}/u.test(first) ? first.toUpperCase() : first
}

/** The byline with what the author card shows; what cannot be read is left out. */
async function readAuthor({ slug, author }: PostDetail): Promise<CardAuthor | null> {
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
  return {
    ...author,
    bio: data?.bio ?? '',
    initial: initialOf(author.name),
    postCount: data?.postCount ?? null,
    // An API from before the total sends none, during a release or after a rollback.
    views: data?.views ?? null,
    // Absent from an older API, which means it cannot.
    followable: data?.followable,
  }
}

export default async function Article({ post, Tag, follow, stats, rail, related }: Props) {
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
      Tag={Tag}
      linkTags
      {...{ content, toc, author, stats, rail }}
      follow={author?.followable && author.handle ? follow?.(author.handle) : undefined}
    >
      {toc.length >= 3 && <TocFollow />}
      {related}
      <PostNav previous={previous} next={next} />
    </ArticleView>
  )
}
