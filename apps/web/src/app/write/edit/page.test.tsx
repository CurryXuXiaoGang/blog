import { afterEach, describe, expect, it, vi } from 'vitest'
import EditPage, { dynamic, metadata, viewport } from './page'

afterEach(() => vi.unstubAllEnvs())

describe('写作页面的登录服务地址可配置', () => {
  it('写作页面的登录服务地址可配置 / 编辑页：默认地址与按请求时的配置', () => {
    vi.stubEnv('AUTH_SERVICE_URL', undefined)
    expect(EditPage().props.authUrl).toBe('https://curryxu.com')
    vi.stubEnv('AUTH_SERVICE_URL', 'http://localhost:5174')
    expect(EditPage().props.authUrl).toBe('http://localhost:5174')
    expect(dynamic).toBe('force-dynamic')
  })
})

describe('写作页面外壳与收录', () => {
  it('写作页面外壳与收录 / 编辑页声明不被搜索引擎收录', () => {
    expect(metadata.robots).toEqual({ index: false, follow: false })
  })

  it('写作页面外壳与收录 / 编辑页的标签页标题是固定的「编辑文章」', () => {
    expect(metadata.title).toBe('编辑文章')
  })
})

describe('手机上的操作条', () => {
  it('手机上的操作条 / 键盘弹出时页面跟着变矮', () => {
    expect(viewport).toEqual({ interactiveWidget: 'resizes-content' })
  })
})
