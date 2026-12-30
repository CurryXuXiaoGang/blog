// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import { logReadFailure } from './read-failure'

afterEach(() => vi.restoreAllMocks())

describe('文章读取失败的日志', () => {
  it.each(['proxy', 'home', 'article', 'search', 'related'] as const)(
    '文章读取失败 / %s：404 不记日志',
    (page) => {
      const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)

      logReadFailure(page, { response: new Response(null, { status: 404 }) }, 'a')

      expect(write).not.toHaveBeenCalled()
    },
  )
})
