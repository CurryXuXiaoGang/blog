import { notFound } from 'next/navigation'
import { apiOptions } from '@/lib/api'
import { getPost } from '@/lib/api-client'

type Props = { params: Promise<{ slug: string }> }

export default async function PostPage({ params }: Props) {
  const { slug } = await params
  const { data, response } = await getPost({ ...apiOptions(), path: { slug }, redirect: 'manual' })
  if (response?.status === 404) notFound()

  if (!data) {
    return (
      <>
        <p>文章暂时读不出来，请稍后重试</p>
        {/* A plain link: the retry has to go back through the server for a fresh status. */}
        <a href={`/posts/${slug}/`} style={{ display: 'inline-block' }}>
          重试
        </a>
      </>
    )
  }

  return <h1>{data.title}</h1>
}
