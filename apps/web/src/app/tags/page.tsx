import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { PostCardBody, TagIndex, TagPosts } from '@/features/post-browsing'
import { CategoryName } from '@/features/post-listing/CategoryName'
import { CategoryTitle } from '@/features/post-listing/CategoryTitle'
import styles from '@/features/post-listing/HomeLayout.module.css'
import ListingLayout from '@/features/post-listing/ListingLayout'
import SearchForm from '@/features/post-search/SearchForm'
import { apiOptions } from '@/lib/api'
import { listPosts, listTags, type PostPage } from '@/lib/api-client'
import { categoryLabel } from '@/lib/category-labels'
import { categoryOf } from '@/lib/categories'
import { DocumentTitle } from '@/lib/i18n/DocumentTitle'
import { translate } from '@/lib/i18n/messages'
import { requestLang } from '@/lib/i18n/server'
import { T } from '@/lib/i18n/T'
import { pageDescription } from '@/lib/page-descriptions'
import { pageMetadata, siteUrl } from '@/lib/page-metadata'
import { pageNumber } from '@/lib/page-number'
import { logReadFailure } from '@/lib/read-failure'

type Props = {
  searchParams: Promise<{ name?: string | string[]; page?: string | string[] }>
}

// Why cache: the title and the page both need the answers; the API is asked once per request.
// Without a name, every tag. No data means the API failed, or is one from before tags (404).
const readTags = cache(async (name?: string) => {
  const { data, response, error } = await listTags({ ...apiOptions(), query: { name } })
  if (!data) logReadFailure('tags', { response, error })
  return data?.items
})

const readPosts = cache(async (tag: string, page: number) => {
  const { data, response, error } = await listPosts({ ...apiOptions(), query: { tag, page } })
  if (!data) logReadFailure('tags', { response, error })
  return data
})

/** What the address opens, or null when it names no page. */
async function openTags(searchParams: Props['searchParams']) {
  const { name, page: raw } = await searchParams
  if (name === undefined) return { index: true as const, tags: await readTags() }
  if (typeof name !== 'string' || name === '') return null
  const page = pageNumber(raw)
  if (page === null) return null

  const base = `/tags?${new URLSearchParams({ name })}`
  const here = raw === undefined ? base : `${base}&page=${page}`
  const opened = {
    index: false as const,
    base,
    here,
    page,
    // A category has a page of its own whether or not any article carries it.
    category: categoryOf(name),
    // Stays unknown when the tags cannot be read.
    spelling: undefined as string | undefined,
  }

  // The tags come first: an API from before tags ignores `tag` and would list every article.
  const tags = await readTags(name)
  if (!tags) return opened
  const { category } = opened
  if (tags.length === 0) {
    if (!category || page > 1) return null
    const posts: PostPage = { items: [], total: 0, page: 1, pageSize: 10, sorts: [] }
    return { ...opened, posts }
  }
  const posts = await readPosts(name, page)
  if (posts) {
    // No articles at all: the last one was taken down between the two reads.
    if (posts.total === 0 && !category) return null
    const pages = Math.max(1, Math.ceil(posts.total / posts.pageSize))
    if (page > pages) return null
  }
  return { ...opened, spelling: tags[0]!.name, posts }
}

/** The address of a tag or category as it is to be indexed. */
function canonical(name: string, page: number): string {
  const query = new URLSearchParams({ name })
  if (page > 1) query.set('page', String(page))
  return `${siteUrl()}/tags?${query}`
}

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const opened = await openTags(searchParams)
  // No title of its own leaves the site's, as on every other page that is not found.
  if (!opened) return {}
  const lang = await requestLang()
  const description = pageDescription(lang, 'tags')
  if (opened.index) {
    const title = translate(lang, 'tagsTitle')
    // What cannot be read names no address, and stays open to be indexed (design D9).
    if (!opened.tags) return { title, description }
    const url = `${siteUrl()}/tags`
    return pageMetadata({ title, ogTitle: translate(lang, 'tags'), description, url, lang })
  }
  const { category, page } = opened
  if (category) {
    const label = categoryLabel(lang, category)
    const title = `${label} · curryxu`
    if (!('posts' in opened) || !opened.posts) return { title, description }
    const url = canonical(category, page)
    return pageMetadata({ title, ogTitle: label, description, url, lang })
  }
  // Without the tags neither the spelling nor the posts are known.
  if (!('posts' in opened) || opened.spelling === undefined)
    return { title: translate(lang, 'tagsTitle'), description }
  const { spelling: name, posts } = opened
  const title = translate(lang, 'tagTitle', { name })
  if (!posts) return { title, description }
  // The address of the tag as the API spells it, not as it was asked for.
  return pageMetadata({
    title,
    ogTitle: translate(lang, 'tagHeading', { name }),
    description,
    url: canonical(name, page),
    lang,
  })
}

export default async function TagsPage({ searchParams }: Props) {
  const opened = await openTags(searchParams)
  if (!opened) notFound()

  if (opened.index) {
    return (
      <>
        <DocumentTitle k="tagsTitle" />
        <TagIndex tags={opened.tags} />
      </>
    )
  }
  const { category, spelling } = opened
  if (category) {
    const { page, base, here } = opened
    const posts = 'posts' in opened ? opened.posts : undefined
    return (
      <>
        <CategoryTitle category={category} />
        <ListingLayout
          current={category}
          search={<SearchForm />}
          heading={<CategoryName category={category} />}
        >
          {posts?.total === 0 ? (
            <div className={styles.notice}>
              <p className={`${styles.status} ${styles.empty}`}>
                <T k="noPosts" />
              </p>
            </div>
          ) : (
            <PostCardBody posts={posts} heading="h3" page={page} base={base} here={here} />
          )}
        </ListingLayout>
      </>
    )
  }
  return (
    <>
      {spelling === undefined ? (
        <DocumentTitle k="tagsTitle" />
      ) : (
        <DocumentTitle k="tagTitle" v={{ name: spelling }} />
      )}
      <TagPosts {...opened} />
    </>
  )
}
