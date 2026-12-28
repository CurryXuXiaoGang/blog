import { afterEach, describe, expect, it, vi } from 'vitest'
import EditPage, { dynamic, metadata } from './page'

const ID = '00000000-0000-4000-8000-000000000001'

afterEach(() => vi.unstubAllEnvs())

const props = async (query: Record<string, string | string[]>) =>
  (await EditPage({ searchParams: Promise.resolve(query) })).props

describe('编辑页的新建与载入', () => {
  it('编辑页的新建与载入 / 从地址栏读编号与「尚未创建」标记', async () => {
    expect(await props({ id: ID })).toMatchObject({ id: ID, isNew: false })
    expect(await props({ id: ID, new: '1' })).toMatchObject({ id: ID, isNew: true })
    expect(await props({})).toMatchObject({ id: null, isNew: false })
    expect(await props({ id: '' })).toMatchObject({ id: null })
  })
})

describe('写作页面的登录服务地址可配置', () => {
  it('写作页面的登录服务地址可配置 / 编辑页：默认地址与按请求时的配置', async () => {
    vi.stubEnv('AUTH_SERVICE_URL', undefined)
    expect(await props({})).toMatchObject({ authUrl: 'https://curryxu.com' })
    vi.stubEnv('AUTH_SERVICE_URL', 'http://localhost:5174')
    expect(await props({})).toMatchObject({ authUrl: 'http://localhost:5174' })
    expect(dynamic).toBe('force-dynamic')
  })
})

describe('写作页面外壳与收录', () => {
  it('写作页面外壳与收录 / 编辑页声明不被搜索引擎收录', () => {
    expect(metadata.robots).toEqual({ index: false, follow: false })
  })
})
