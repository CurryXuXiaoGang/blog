import { describe, expect, it } from 'vitest'
import { CATEGORIES, categoryOf } from './categories'

describe('分类页', () => {
  it.each(['ai', 'ＡＩ', ' A I ', 'Ａ　Ｉ'])('写法不同只有一个规范地址：「%s」是 AI', (name) => {
    expect(categoryOf(name)).toBe('AI')
  })

  it('写法不同只有一个规范地址：中间有空格的「开发 工具」是开发工具', () => {
    expect(categoryOf('开发 工具')).toBe('开发工具')
  })

  it.each(['AI 工具', '示例', ''])('单个标签的文章：「%s」不是分类', (name) => {
    expect(categoryOf(name)).toBeUndefined()
  })

  it('分类导航：九个分类依次列出', () => {
    expect(CATEGORIES).toEqual([
      'AI',
      '软件',
      '硬件',
      '具身智能',
      '开发工具',
      '项目管理',
      '职场',
      '商业',
      '生活',
    ])
  })
})
