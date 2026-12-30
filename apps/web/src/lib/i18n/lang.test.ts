/**
 * Proves: site-language / 界面语言的决定（含带标记的记录）、选择只保留到浏览器关闭、
 * 账号语言的应用、退出登录后忘掉账号语言、搜索引擎看到的语言、英文界面的文字
 */
import { describe, it, expect } from 'vitest'
import {
  htmlLang,
  LANG_COOKIE,
  parseRecord,
  pickLang,
  settle,
  type Account,
  type LangRecord,
  CONTENT_LANG,
} from './lang'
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

  it.each([
    ['en.account', 'zh-CN', 'en'],
    ['zh.unsaved', 'en-US', 'zh'],
  ])('界面语言的决定 / 带标记的记录 %s', (cookie, header, lang) => {
    expect(pickLang(cookie, header)).toBe(lang)
  })

  it.each(['fr.account', 'en.other', 'en.', 'en.account.x', 'account'])(
    '界面语言的决定 / 记录值 %s 不认识',
    (cookie) => {
      expect(pickLang(cookie, null)).toBe('zh')
      expect(pickLang(cookie, 'en-US')).toBe('en')
      expect(parseRecord(cookie)).toBeNull()
    },
  )

  it('选择只保留到浏览器关闭 / 记录的读法', () => {
    expect(parseRecord('zh')).toEqual({ lang: 'zh', mark: '' })
    expect(parseRecord('en.account')).toEqual({ lang: 'en', mark: 'account' })
    expect(parseRecord('en.unsaved')).toEqual({ lang: 'en', mark: 'unsaved' })
    expect(parseRecord(undefined)).toBeNull()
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

/** Design D10a, cell by cell. The record is in en, the account in zh, so the source shows. */
describe('账号语言的应用 / 答复与记录', () => {
  const chose: Account = { signedIn: true, language: 'zh' }
  const none: Account = { signedIn: true, language: null }
  const out: Account = { signedIn: false, language: null }
  const clicked: LangRecord = { lang: 'en', mark: '' }
  const copied: LangRecord = { lang: 'en', mark: 'account' }
  const unsaved: LangRecord = { lang: 'en', mark: 'unsaved' }
  const theirs: LangRecord = { lang: 'zh', mark: 'account' }

  it.each<[string, LangRecord | null, Account, LangRecord | null]>([
    ['账号选过，记录是点的', clicked, chose, theirs],
    ['账号选过，记录是账号的', copied, chose, theirs],
    ['账号选过，记录是没存进的', unsaved, chose, unsaved],
    ['账号选过，记录是没存进的、和账号相同', { lang: 'zh', mark: 'unsaved' }, chose, theirs],
    ['账号选过，没有记录', null, chose, theirs],
    ['账号没选过，记录是点的', clicked, none, clicked],
    ['账号没选过，记录是账号的', copied, none, null],
    ['账号没选过，记录是没存进的', unsaved, none, unsaved],
    ['账号没选过，没有记录', null, none, null],
    ['没登录，记录是点的', clicked, out, clicked],
    ['没登录，记录是账号的', copied, out, null],
    ['没登录，记录是没存进的', unsaved, out, null],
    ['没登录，没有记录', null, out, null],
  ])('%s', (_, record, account, next) => {
    expect(settle(record, account)).toEqual(next)
  })

  it('没登录时不理会答复里的语言', () => {
    expect(settle(null, { signedIn: false, language: 'zh' })).toBeNull()
  })
})

describe('作者写的内容不翻译', () => {
  it('作者写的内容不翻译 / 内容语言是 zh-CN', () => {
    expect(CONTENT_LANG).toBe('zh-CN')
  })
})
