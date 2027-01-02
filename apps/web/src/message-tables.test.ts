/** Proves: site-language / 英文界面的文字、写作页面的英文界面 */
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import * as subscribe from './app/subscribe/messages'
import { followingText, followText, myFollowsText } from './features/author-follows/followText'
import { enEntry, zhEntry } from './features/blog-admin/entryMessages'
import * as admin from './features/blog-admin/messages'
import * as guidelines from './features/open-writing/guidelines'
import * as openWriting from './features/open-writing/messages'
import * as authoring from './features/post-authoring/messages'
import { NAV_TEXT } from './features/post-listing/categoryLabels'
import * as listing from './features/post-listing/messages'
import { RANKING_TEXT } from './features/post-listing/rankingText'
import { SORT_TEXT } from './features/post-listing/sortText'
import * as reactions from './features/post-reactions/messages'
import { readText } from './features/post-reactions/readMessages'
import * as readerData from './features/reader-data/messages'
import { CATEGORIES } from './lib/categories'
import { categoryLabel } from './lib/category-labels'
import * as shared from './lib/i18n/messages'
import { descriptions } from './lib/page-descriptions'

type Words = Record<string, string>

const categories = (lang: 'zh' | 'en'): Words =>
  Object.fromEntries(CATEGORIES.map((category) => [category, categoryLabel(lang, category)]))

/** A list has no keys of its own: each sentence goes by its place. */
const numbered = (list: string[]): Words => Object.fromEntries(list.entries())

/** The tables of one file as one, each key under its table's name: none can cover another. */
const together = (tables: Record<string, Record<'zh' | 'en', Words>>) => {
  const words = (lang: 'zh' | 'en'): Words =>
    Object.fromEntries(
      Object.entries(tables).flatMap(([name, table]) =>
        Object.entries(table[lang]).map(([key, text]) => [`${name}.${key}`, text]),
      ),
    )
  return { zh: words('zh'), en: words('en') }
}

/**
 * Every file that eslint.config.mjs lets hold Chinese, with its words by key. Only the values are
 * checked, so a key may be Chinese.
 */
const TABLES: Record<string, { zh: Words; en: Words }> = {
  'src/lib/i18n/messages.ts': shared,
  'src/features/post-authoring/messages.ts': authoring,
  'src/features/blog-admin/messages.ts': admin,
  'src/features/blog-admin/entryMessages.ts': { zh: zhEntry, en: enEntry },
  'src/features/open-writing/messages.ts': openWriting,
  'src/features/open-writing/guidelines.ts': {
    zh: numbered(guidelines.zh),
    en: numbered(guidelines.en),
  },
  'src/features/post-listing/messages.ts': listing,
  'src/features/post-listing/categoryLabels.ts': NAV_TEXT,
  'src/features/post-listing/sortText.ts': SORT_TEXT,
  'src/features/post-listing/rankingText.ts': RANKING_TEXT,
  'src/features/post-reactions/messages.ts': reactions,
  'src/features/post-reactions/readMessages.ts': readText,
  'src/features/reader-data/messages.ts': readerData,
  'src/app/subscribe/messages.ts': subscribe,
  'src/features/author-follows/followText.ts': together({
    followText,
    followingText,
    myFollowsText,
  }),
  'src/lib/page-descriptions.ts': descriptions,
  'src/lib/category-labels.ts': { zh: categories('zh'), en: categories('en') },
}

/** The files on that list that hold no words of the interface, and why. */
const NOT_TABLES: Record<string, string> = {
  'src/lib/categories.ts': 'the tags of articles, which are not translated',
}

// The language button names the other language in that language.
const CHINESE_IN_ENGLISH: Words = { 'src/lib/i18n/messages.ts otherLanguage': '中文' }

const WIDE = /[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/

function problems(file: string, { zh, en }: { zh: Words; en: Words }): string[] {
  return [...new Set([...Object.keys(zh), ...Object.keys(en)])].flatMap((key) => {
    const found = [
      ...(zh[key] === undefined ? ['no Chinese'] : zh[key].trim() ? [] : ['the Chinese is blank']),
      ...(en[key] === undefined ? ['no English'] : en[key].trim() ? [] : ['the English is blank']),
    ]
    const allowed = CHINESE_IN_ENGLISH[`${file} ${key}`]
    if (allowed === undefined ? WIDE.test(en[key] ?? '') : en[key] !== allowed) {
      found.push(`the English is “${en[key]}”`)
    }
    return found.map((what) => `${key}: ${what}`)
  })
}

describe('中英文字表', () => {
  it.each(Object.entries(TABLES))(
    '中英文字表 / %s：两种语言都有、都不是空的，英文里没有中文',
    (file, table) => {
      expect(Object.keys(table.zh)).not.toEqual([])
      expect(problems(file, table)).toEqual([])
    },
  )

  it('中英文字表 / 检查本身：缺一种、留空、英文里有中文都说得出是哪一句，中文的 key 不算', () => {
    const zh = { a: '甲', b: '乙', c: ' ', d: '丁', 软件: '软件' }
    const en = { a: 'A', c: 'C', d: '', e: 'E', f: 'F，', 软件: 'Software' }
    expect(problems('x.ts', { zh, en })).toEqual([
      'b: no English',
      'c: the Chinese is blank',
      'd: the English is blank',
      'e: no Chinese',
      'f: no Chinese',
      'f: the English is “F，”',
    ])
  })

  describe('eslint 的名单', () => {
    let listed: string[]

    // Loading the config loads every plugin; see lint-rules.test.ts for how long that can take.
    beforeAll(async () => {
      const { default: config } = await import('../eslint.config.mjs')
      listed = (config as { rules?: object; ignores?: string[] }[])
        .filter(({ rules }) => rules && 'no-restricted-syntax' in rules)
        .flatMap(({ ignores = [] }) => ignores)
        .filter((file) => !file.startsWith('**/*.test.'))
    }, 300_000)

    it('中英文字表 / 名单里的每一份都查过，或写明了不查的理由', () => {
      const unchecked = listed.filter((file) => !(file in TABLES) && !(file in NOT_TABLES))
      expect(
        unchecked,
        'On the list in eslint.config.mjs but not checked. Add each to TABLES in ' +
          'src/message-tables.test.ts, or to NOT_TABLES with the reason if it holds no words of ' +
          'the interface',
      ).toEqual([])
    })

    it('中英文字表 / 查过的每一份都在名单里', () => {
      // An exception may be written down before the change that brings the file is merged.
      const here = Object.keys(NOT_TABLES).filter((f) => existsSync(resolve(__dirname, '..', f)))
      const unlisted = [...Object.keys(TABLES), ...here].filter((file) => !listed.includes(file))
      expect(
        unlisted,
        'In src/message-tables.test.ts but not on the list in eslint.config.mjs. Add each to the ' +
          'ignores of the no-restricted-syntax rule there, or remove it here',
      ).toEqual([])
    })
  })
})
