import type { ReactNode } from 'react'
import type { PostDetail } from '@/lib/api-client'
import ArticleView from './ArticleView'
import PostNav from './PostNav'
import { renderArticle } from './renderArticle'

type Props = {
  post: PostDetail
  /** Comes between the body and the previous and next posts. */
  related?: ReactNode
}

export default async function Article({ post, related }: Props) {
  const { language, title, publishedAt, updatedAt, readingMinutes, previous, next } = post
  const { content, toc } = await renderArticle(post.bodyMarkdown, language ?? 'zh')
  return (
    <ArticleView
      {...{ language, title, publishedAt, updatedAt, readingMinutes }}
      // An API from before tags sends none, during a release or after a rollback.
      tags={post.tags ?? []}
      linkTags
      {...{ content, toc }}
    >
      {related}
      <PostNav previous={previous} next={next} />
    </ArticleView>
  )
}
