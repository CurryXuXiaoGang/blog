import type { ReactNode } from 'react'
import type { PostDetail } from '@/lib/api-client'
import ArticleView from './ArticleView'
import PostNav from './PostNav'
import { renderMarkdown } from './renderMarkdown'

type Props = {
  post: PostDetail
  /** Comes between the body and the previous and next posts. */
  related?: ReactNode
}

export default async function Article({ post, related }: Props) {
  const { title, publishedAt, updatedAt, readingMinutes, previous, next } = post
  return (
    <ArticleView
      {...{ title, publishedAt, updatedAt, readingMinutes }}
      {...await renderMarkdown(post.bodyMarkdown)}
    >
      {related}
      <PostNav previous={previous} next={next} />
    </ArticleView>
  )
}
