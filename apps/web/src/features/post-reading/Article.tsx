import type { PostDetail } from '@/lib/api-client'
import ArticleView from './ArticleView'
import PostNav from './PostNav'
import { renderMarkdown } from './renderMarkdown'

export default async function Article({ post }: { post: PostDetail }) {
  const { title, publishedAt, updatedAt, readingMinutes, previous, next } = post
  return (
    <ArticleView
      {...{ title, publishedAt, updatedAt, readingMinutes }}
      // An API from before tags sends none, during a release or after a rollback.
      tags={post.tags ?? []}
      linkTags
      {...await renderMarkdown(post.bodyMarkdown)}
    >
      <PostNav previous={previous} next={next} />
    </ArticleView>
  )
}
