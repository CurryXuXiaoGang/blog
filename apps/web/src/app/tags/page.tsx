import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { TagIndex, TagPosts } from '@/features/post-browsing'
import { apiOptions } from '@/lib/api'
import { listPosts, listTags } from '@/lib/api-client'
import { DocumentTitle } from '@/lib/i18n/DocumentTitle'
import { translate } from '@/lib/i18n/messages'
import { requestLang } from '@/lib/i18n/server'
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
    // Stays unknown when the tags cannot be read.
    spelling: undefined as string | undefined,
  }

  // The tags come first: an API from before tags ignores `tag` and would list every article.
  const tags = await readTags(name)
  if (!tags) return opened
  if (tags.length === 0) return null
  const posts = await readPosts(name, page)
  // No articles at all: the last one was taken down between the two reads.
  if (posts && (posts.total === 0 || page > Math.ceil(posts.total / posts.pageSize))) return null
  return { ...opened, spelling: tags[0]!.name, posts }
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
  // Without the tags neither the spelling nor the posts are known.
  if (!('posts' in opened)) return { title: translate(lang, 'tagsTitle'), description }
  const { spelling: name, posts, page } = opened
  const title = translate(lang, 'tagTitle', { name })
  if (!posts) return { title, description }
  // The address of the tag as the API spells it, not as it was asked for.
  const query = new URLSearchParams({ name })
  if (page > 1) query.set('page', String(page))
  return pageMetadata({
    title,
    ogTitle: translate(lang, 'tagHeading', { name }),
    description,
    url: `${siteUrl()}/tags?${query}`,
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
  const { spelling } = opened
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
