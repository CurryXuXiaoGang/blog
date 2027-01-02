import { Pagination, PostList } from '@/features/post-listing'
import type { PostPage } from '@/lib/api-client'
import ReadFailed from './ReadFailed'

type Props = {
  /** The articles on this page; absent when they could not be read. */
  posts?: PostPage
  /** The level of the titles, below the heading above the list. */
  heading: 'h2' | 'h3'
  page: number
  /** The address of the first page of this list. */
  base: string
  /** The address being looked at. */
  here: string
  /** Passed on to the list. */
  withDate?: boolean
}

/** What the card of a tag or a month holds. */
export default function PostCardBody({ posts, heading, page, base, here, withDate }: Props) {
  if (!posts) return <ReadFailed href={here} />
  return (
    <>
      <PostList posts={posts.items} heading={heading} withDate={withDate} />
      <Pagination page={page} pages={Math.ceil(posts.total / posts.pageSize)} base={base} />
    </>
  )
}
