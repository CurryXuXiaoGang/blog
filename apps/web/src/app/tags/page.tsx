import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { PostCardBody, TagIndex, TagPosts } from '@/features/post-browsing'
import { CategoryName } from '@/features/post-listing/CategoryName'
import { CategoryTitle } from '@/features/post-listing/CategoryTitle'
import styles from '@/features/post-listing/HomeLayout.module.css'
import ListingLayout from '@/features/post-listing/ListingLayout'
import { ListingTitle } from '@/features/post-listing/ListingTitle'
import { SortTabs } from '@/features/post-listing/SortTabs'
import { SORT_TEXT } from '@/features/post-listing/sortText'
import SearchForm from '@/features/post-search/SearchForm'
import { apiOptions } from '@/lib/api'
import { listPosts, listTags } from '@/lib/api-client'
import { categoryLabel } from '@/lib/category-labels'
import { categoryOf } from '@/lib/categories'
import { DocumentTitle } from '@/lib/i18n/DocumentTitle'
import { translate } from '@/lib/i18n/messages'
import { requestLang } from '@/lib/i18n/server'
import { T } from '@/lib/i18n/T'
import { hotRequested, sortsOf } from '@/lib/list-sort'
import { pageDescription } from '@/lib/page-descriptions'
import { pageMetadata, siteUrl } from '@/lib/page-metadata'
import { pageNumber } from '@/lib/page-number'
import { logReadFailure } from '@/lib/read-failure'
import { writingIsOpen } from '@/lib/writing-open'

type Props = {
  searchParams: Promise<{
    name?: string | string[]
    page?: string | string[]
    sort?: string | string[]
  }>
}

// Why cache: the title and the page both need the answers; the API is asked once per request.
// Without a name, every tag. No data means the API failed, or is one from before tags (404).
const readTags = cache(async (name?: string) => {
  const { data, response, error } = await listTags({ ...apiOptions(), query: { name } })
  if (!data) logReadFailure('tags', { response, error })
  return data?.items
})

const readPosts = cache(async (tag: string, page: number, hot: boolean) => {
  const query = hot ? { tag, page, sort: 'likes' as const } : { tag, page }
  const { data, response, error } = await listPosts({ ...apiOptions(), query })
  if (!data) logReadFailure('tags', { response, error })
  return { data, status: response?.status }
})

/** What the address opens, or null when it names no page. */
async function openTags(searchParams: Props['searchParams']) {
  const { name, page: raw, sort } = await searchParams
  if (name === undefined) return { index: true as const, tags: await readTags() }
  if (typeof name !== 'string' || name === '') return null
  const page = pageNumber(raw)
  if (page === null) return null

  // A category has a page of its own whether or not any article carries it.
  const category = categoryOf(name)
  const hot = hotRequested(sort)
  // Only the categories have a most liked list.
  if (hot === null || (hot && !category)) return null

  const latest = `/tags?${new URLSearchParams({ name })}`
  const base = hot ? `${latest}&sort=hot` : latest
  const here = raw === undefined ? base : `${base}&page=${page}`
  const opened = {
    index: false as const,
    latest,
    base,
    here,
    page,
    hot,
    category,
    // Stays unknown when the tags cannot be read.
    spelling: undefined as string | undefined,
  }

  // The tags come first: an API from before tags ignores `tag` and would list every article.
  const tags = await readTags(name)
  if (!tags) return opened
  if (tags.length === 0 && !category) return null
  const { data: posts, status } = await readPosts(name, page, hot)
  // Likes switched off, or an API from before the orders: the latest list is not the hot one.
  if (hot && (status === 404 || (posts && !sortsOf(posts).includes('likes')))) return null
  if (posts) {
    // No articles at all: the last one was taken down between the two reads.
    if (posts.total === 0 && !category) return null
    const pages = Math.max(1, Math.ceil(posts.total / posts.pageSize))
    if (page > pages) return null
  }
  return { ...opened, spelling: tags[0]?.name, posts }
}

/** The address of a tag or category as it is to be indexed. */
function canonical(name: string, page: number, hot = false): string {
  const query = new URLSearchParams({ name })
  if (hot) query.set('sort', 'hot')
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
  const { category, page, hot } = opened
  if (category) {
    const label = categoryLabel(lang, category)
    const ogTitle = hot ? `${label} · ${SORT_TEXT[lang].hot}` : label
    const title = `${ogTitle} · curryxu`
    if (!('posts' in opened) || !opened.posts) return { title, description }
    const url = canonical(category, page, hot)
    return pageMetadata({ title, ogTitle, description, url, lang })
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
  const { name } = await searchParams
  // Only a category page has the link to the writing page, so only it asks.
  const [opened, writingOpen] = await Promise.all([
    openTags(searchParams),
    typeof name === 'string' && categoryOf(name) ? writingIsOpen('tags') : false,
  ])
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
    const { page, hot, latest, base, here } = opened
    const posts = 'posts' in opened ? opened.posts : undefined
    // "Latest" alone is no choice, so there are tabs only with likes on.
    const tabs = sortsOf(posts).includes('likes') ? <SortTabs base={latest} hot={hot} /> : undefined
    const hotTitle = (lang: 'zh' | 'en') =>
      `${categoryLabel(lang, category)} · ${SORT_TEXT[lang].hot} · curryxu`
    return (
      <>
        {hot ? (
          <ListingTitle titles={{ zh: hotTitle('zh'), en: hotTitle('en') }} />
        ) : (
          <CategoryTitle category={category} />
        )}
        <ListingLayout
          current={category}
          ranking={sortsOf(posts).includes('views')}
          writingOpen={writingOpen}
          search={<SearchForm />}
          heading={<CategoryName category={category} />}
          tabs={tabs}
          quietHeading={tabs !== undefined}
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
