import { describe, it, expect } from 'vitest'
import { sanitizeLegalHtml, ALLOWED_TAGS } from './sanitize'

describe('协议页面 / 正文含脚本时被移除', () => {
  it('script 标签及内容被移除', () => {
    const result = sanitizeLegalHtml('<script>alert(1)</script><p>普通段落</p>')
    expect(result).not.toContain('script')
    expect(result).not.toContain('alert(1)')
    expect(result).toContain('<p>普通段落</p>')
  })

  it('img onerror 属性被移除', () => {
    const result = sanitizeLegalHtml('<img src="x" onerror="alert(1)"><p>普通段落</p>')
    expect(result).not.toContain('onerror')
    expect(result).not.toContain('alert(1)')
    expect(result).toContain('<p>普通段落</p>')
  })

  it('javascript: href 被去掉', () => {
    const result = sanitizeLegalHtml('<a href="javascript:alert(1)">x</a>')
    expect(result).not.toContain('javascript:')
    expect(result).toContain('x')
  })

  it('style 标签的内容整体消失', () => {
    const result = sanitizeLegalHtml('<style>p{color:#333}</style><p>正文</p>')
    expect(result).not.toContain('p{color:#333}')
    expect(result).not.toContain('style')
    expect(result).toContain('<p>正文</p>')
  })

  it('title 标签的内容整体消失', () => {
    const result = sanitizeLegalHtml('<title>用户协议</title><p>正文</p>')
    expect(result).not.toContain('用户协议')
    expect(result).not.toContain('<title>')
    expect(result).toContain('<p>正文</p>')
  })

  it('h1 转换为 h2', () => {
    const result = sanitizeLegalHtml('<h1>第一条</h1>')
    expect(result).toContain('<h2>第一条</h2>')
    expect(result).not.toContain('<h1>')
  })

  it('保留表格标签', () => {
    const html =
      '<table><thead><tr><th>标题</th></tr></thead><tbody><tr><td>内容</td></tr></tbody></table>'
    const result = sanitizeLegalHtml(html)
    expect(result).toContain('<table>')
    expect(result).toContain('<td>内容</td>')
  })

  it('保留 strong 标签', () => {
    const result = sanitizeLegalHtml('<strong>重要</strong>')
    expect(result).toContain('<strong>重要</strong>')
  })

  it('完整 HTML 文档只保留 body 内容', () => {
    const html =
      '<!DOCTYPE html><html><head><title>Title</title><style>body{}</style></head><body><p>正文</p></body></html>'
    const result = sanitizeLegalHtml(html)
    expect(result.trim()).toBe('<p>正文</p>')
  })

  it('data: href 被去掉', () => {
    const result = sanitizeLegalHtml('<a href="data:text/html,<script>alert(1)</script>">点击</a>')
    expect(result).not.toContain('data:')
    expect(result).toContain('点击')
  })

  it('vbscript: href 被去掉', () => {
    const result = sanitizeLegalHtml('<a href="vbscript:msgbox(1)">点击</a>')
    expect(result).not.toContain('vbscript:')
    expect(result).toContain('点击')
  })

  it('保留 href 但去掉 target 和 onclick', () => {
    const result = sanitizeLegalHtml(
      '<a href="https://example.com" target="_blank" onclick="x()">链接</a>',
    )
    expect(result).toContain('href="https://example.com"')
    expect(result).not.toContain('target')
    expect(result).not.toContain('onclick')
    expect(result).toContain('链接')
  })

  it('ALLOWED_TAGS 包含所有必要标签', () => {
    const required = [
      'h2',
      'h3',
      'p',
      'ul',
      'ol',
      'li',
      'strong',
      'em',
      'br',
      'a',
      'table',
      'thead',
      'tbody',
      'tr',
      'th',
      'td',
    ]
    for (const tag of required) {
      expect(ALLOWED_TAGS).toContain(tag)
    }
  })
})
