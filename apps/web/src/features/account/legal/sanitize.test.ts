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

describe('协议页面 / 表格滚动容器包装', () => {
  it('单个表格被包装恰好一次', () => {
    const html =
      '<table><thead><tr><th>列</th></tr></thead><tbody><tr><td>值</td></tr></tbody></table>'
    const result = sanitizeLegalHtml(html)
    // The wrapper must be present exactly once.
    expect(result).toContain('<div data-table-scroll=""><table>')
    expect(result).toContain('</table></div>')
    // Not double-wrapped.
    expect(result).not.toContain('<div data-table-scroll=""><div data-table-scroll="">')
    expect((result.match(/<div data-table-scroll="">/g) ?? []).length).toBe(1)
  })

  it('空表格 <table></table> 产生合法输出', () => {
    const result = sanitizeLegalHtml('<table></table>')
    expect(result).toBe('<div data-table-scroll=""><table></table></div>')
  })

  it('多个表格各自获得独立的包装容器', () => {
    const html = '<table><tr><td>A</td></tr></table><p>段落</p><table><tr><td>B</td></tr></table>'
    const result = sanitizeLegalHtml(html)
    expect((result.match(/<div data-table-scroll="">/g) ?? []).length).toBe(2)
    expect((result.match(/<\/table><\/div>/g) ?? []).length).toBe(2)
  })

  it('嵌套表格：每个 table 元素各有一个包装，输出合法', () => {
    // sanitize-html allows nested tables since both table and td are in ALLOWED_TAGS.
    const html =
      '<table><tbody><tr><td><table><tbody><tr><td>内层</td></tr></tbody></table></td></tr></tbody></table>'
    const result = sanitizeLegalHtml(html)
    // Each <table> tag gets a wrapper.
    expect((result.match(/<div data-table-scroll="">/g) ?? []).length).toBe(2)
    expect((result.match(/<\/table><\/div>/g) ?? []).length).toBe(2)
    // Result must contain the inner cell text.
    expect(result).toContain('内层')
  })

  it('SECURITY: 用户注入的 <div data-table-scroll> 在 sanitize-html 阶段被移除', () => {
    // div is not in ALLOWED_TAGS — sanitize-html strips it before post-processing.
    const result = sanitizeLegalHtml('<div data-table-scroll="x"><p>注入段落</p></div>')
    // After sanitize-html, div is gone; after post-processing, no table so no wrapper is added.
    // The injected data-table-scroll must NOT appear — only post-processing adds that attribute.
    expect(result).not.toContain('<div data-table-scroll="x">')
    expect(result).not.toContain('data-table-scroll="x"')
    // The inner paragraph text survives (sanitize-html keeps text even when stripping the wrapper tag).
    expect(result).toContain('<p>注入段落</p>')
  })

  it('SECURITY: table 上的 data-table-scroll 属性在 sanitize-html 阶段被剥除', () => {
    // allowedAttributes only permits a[href] — data-* on table is stripped.
    // Post-processing then adds data-table-scroll="" (empty string) from the sanitizer itself.
    const result = sanitizeLegalHtml(
      '<table data-table-scroll="attacker"><tr><td>内容</td></tr></table>',
    )
    // The attacker value must not survive.
    expect(result).not.toContain('data-table-scroll="attacker"')
    // The post-processor wrapper is present with an empty string value.
    expect(result).toContain('<div data-table-scroll=""><table>')
    expect(result).toContain('内容')
  })

  it('SECURITY: 现有 XSS 场景经过包装后仍然安全', () => {
    // Nested XSS attempt inside a table — sanitize-html strips the script before wrapping.
    const result = sanitizeLegalHtml(
      '<table><tr><td><script>alert(1)</script>正常内容</td></tr></table>',
    )
    expect(result).not.toContain('script')
    expect(result).not.toContain('alert(1)')
    expect(result).toContain('正常内容')
    // Table still gets its wrapper.
    expect(result).toContain('<div data-table-scroll="">')
  })
})
