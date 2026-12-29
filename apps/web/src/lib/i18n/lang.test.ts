import { describe, it, expect } from 'vitest'
import { htmlLang, LANG_COOKIE, pickLang } from './lang'
import { translate } from './messages'

describe('界面语言的决定', () => {
  it.each([
    ['zh-TW', 'zh'],
    ['en-US', 'en'],
    ['fr', 'en'],
  ])('界面语言的决定 / 按浏览器语言 %s', (header, lang) => {
    expect(pickLang(undefined, header)).toBe(lang)
  })

  it('界面语言的决定 / 取权重最高的一项', () => {
    expect(pickLang(undefined, 'en-US;q=0.8, zh-CN')).toBe('zh')
  })

  it('界面语言的决定 / 权重写成大写 Q', () => {
    expect(pickLang(undefined, 'zh-CN;Q=0.5, en-US')).toBe('en')
  })

  it('界面语言的决定 / 权重相同取最先的一项', () => {
    expect(pickLang(undefined, 'en-US, zh-CN')).toBe('en')
  })

  it('界面语言的决定 / 点过的优先', () => {
    expect(LANG_COOKIE).toBe('blog_lang')
    expect(pickLang('zh', 'en-US')).toBe('zh')
    expect(pickLang('en', 'zh-CN')).toBe('en')
  })

  it.each([null, '', '*'])('界面语言的决定 / 没有首选语言 %j', (header) => {
    expect(pickLang(undefined, header)).toBe('zh')
  })

  it('界面语言的决定 / 记录值不认识', () => {
    expect(pickLang('fr', null)).toBe('zh')
  })
})

describe('搜索引擎看到的语言', () => {
  it('搜索引擎看到的语言 / 爬虫请求', () => {
    const lang = pickLang(undefined, null)
    expect(lang).toBe('zh')
    expect(htmlLang(lang)).toBe('zh-CN')
    expect(htmlLang('en')).toBe('en')
  })
})

describe('英文界面的文字', () => {
  it('英文界面的文字 / 占位符代入数值', () => {
    expect(translate('en', 'readingMinutes', { n: 1 })).toBe('1 min read')
    expect(translate('zh', 'readingMinutes', { n: 1 })).toBe('约 1 分钟读完')
  })
})
