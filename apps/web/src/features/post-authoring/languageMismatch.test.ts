import { describe, expect, it } from 'vitest'
import { languageMismatch } from './languageMismatch'

const words = (n: number) => 'word '.repeat(n)
const han = (n: number) => '字'.repeat(n)

describe('语言与正文明显不符时提醒', () => {
  it('语言与正文明显不符时提醒 / 英文正文选着中文', () => {
    expect(languageMismatch(words(50), 'zh')).toBe('en')
  })

  it('语言与正文明显不符时提醒 / 中文正文夹英文代码与术语', () => {
    const code = `\`\`\`js\n${'const value = other\n'.repeat(100)}\`\`\``

    expect(languageMismatch(`${han(200)} ${words(20)}\n\n${code}`, 'zh')).toBeNull()
  })

  it('语言与正文明显不符时提醒 / 反过来', () => {
    expect(languageMismatch(han(300), 'en')).toBe('zh')
  })

  it.each([
    ['29 个单词', words(29), null],
    ['30 个单词', words(30), 'en'],
    ['汉字恰为单词数的十分之一', words(30) + han(3), null],
    ['汉字少于单词数的十分之一', words(31) + han(3), 'en'],
    ['带撇号和连字符的各算一个单词', "don't well-known it’s ".repeat(9) + "e-mail can't", null],
  ])('语言与正文明显不符时提醒 / 选中文：%s', (_, body, expected) => {
    expect(languageMismatch(body, 'zh')).toBe(expected)
  })

  it.each([
    ['99 个汉字', han(99), null],
    ['100 个汉字', han(100), 'zh'],
    ['汉字与英文单词一样多', `${han(100)} ${words(100)}`, null],
    ['汉字多于英文单词', `${han(101)} ${words(100)}`, 'zh'],
    ['全角标点不算汉字', `${han(99)}${'，。'.repeat(20)}`, null],
  ])('语言与正文明显不符时提醒 / 选英文：%s', (_, body, expected) => {
    expect(languageMismatch(body, 'en')).toBe(expected)
  })

  const hidden = words(40)
  it.each([
    ['代码块', `\`\`\`\n${hidden}\n\`\`\``],
    ['波浪线代码块', `~~~md\n${hidden}\n~~~`],
    ['缩进代码块', `    ${hidden}`],
    ['行内代码', '`word` '.repeat(40)],
    ['链接地址', `[链接](https://example.com/${'word/'.repeat(40)})`],
    ['图片地址', `![](/${'word/'.repeat(40)}a.png)`],
    ['引用定义', `[图]: /${'word/'.repeat(40)}`],
    ['裸网址', `见 https://example.com/${'word/'.repeat(40)}`],
    ['尖括号网址', `<https://example.com/${'word/'.repeat(40)}>`],
    ['HTML 标签', '<span class="one two">字</span> '.repeat(20)],
    ['HTML 注释', `<!-- ${hidden} -->`],
    ['HTML 代码块', `<pre><code>\n${hidden}\n</code></pre>`],
    ['行内 HTML 代码', `见 <code>${hidden}</code>`],
    ['带属性的行内 HTML 代码', `见 <CODE class="a>b">**${hidden.trim()}**</CODE >`],
    ['一段里的几处行内 HTML 代码', '<code>word</code> '.repeat(40)],
  ])('语言与正文明显不符时提醒 / %s不计', (_, body) => {
    expect(languageMismatch(body, 'zh')).toBeNull()
  })

  it.each([
    ['链接文字', `[${words(30)}](/a)`],
    ['HTML 标签之间的文字', `<div>\n${words(30)}\n</div>`],
    ['行内 HTML 代码前后的文字', `${words(15)}<code>x</code> ${words(15)}`],
    ['没有闭合的行内 HTML 代码之后的文字', `见 <code> ${words(30)}`],
    ['代码块之后、另一处行内代码之前的文字', `<code>\nx\n</code>\n\n${words(30)}\n\n见</code>`],
    ['列表、引用与标题', `## ${words(10)}\n\n- ${words(10)}\n\n> ${words(10)}`],
  ])('语言与正文明显不符时提醒 / %s照算', (_, body) => {
    expect(languageMismatch(body, 'zh')).toBe('en')
  })

  it('语言与正文明显不符时提醒 / 语言未知时不提醒', () => {
    expect(languageMismatch(words(50), undefined)).toBeNull()
    expect(languageMismatch(han(300), undefined)).toBeNull()
  })
})
