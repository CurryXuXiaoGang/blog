/** GET /api/v1/admin/site, until the generated client has it. */
import { client } from '@/lib/api-client/client.gen'

export type SiteSummary = { pendingPosts: number }

type Options = {
  baseUrl: string
  signal: AbortSignal
  cache?: 'no-store'
  redirect?: 'manual'
  headers?: Record<string, string>
}

export const getAdminSite = (options: Options) =>
  client.get<{ 200: SiteSummary }, { default: unknown }>({
    url: '/api/v1/admin/site',
    ...options,
  })
