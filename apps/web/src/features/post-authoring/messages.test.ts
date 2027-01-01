/** Proves: site-language / 写作页面的英文界面 */
import { describe, expect, it } from 'vitest'
import { en, write, zh, type WriteKey } from './messages'

const keys = Object.keys(zh) as WriteKey[]
const holes = (text: string) => [...new Set(text.match(/\{\w+\}/g))].sort()

describe('写作页面的英文界面', () => {
  it('写作页面的英文界面 / 两张表的 key 相同', () => {
    expect(Object.keys(en).sort()).toEqual([...keys].sort())
  })

  it.each(keys)('写作页面的英文界面 / %s 的占位符两边相同', (key) => {
    expect(holes(en[key])).toEqual(holes(zh[key]))
  })

  it.each(keys)('写作页面的英文界面 / %s 的英文不含中文与全角标点', (key) => {
    expect(en[key]).not.toMatch(/[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/)
  })

  it.each(keys.filter((key) => key.endsWith('ForWriters')))(
    '写作页面的英文界面 / %s：给其他作者的话有站长那一句对应，不让他们去发布或更新',
    (key) => {
      expect(keys).toContain(key.replace(/ForWriters$/, ''))
      expect(zh[key]).not.toMatch(/发布|更新/)
      // Says what name readers will see, and tells nobody to publish (design D21).
      const said = en[key].replace(/^Published under the name /, '')
      expect(said).not.toMatch(/\b(publish|update)/i)
    },
  )

  // Decided word for word (design D21).
  it.each<[WriteKey, string, string]>([
    ['bylineName', '通过后署名「{name}」', 'Published under the name “{name}” once approved'],
    [
      'draftPrivacy',
      '没提交的草稿，网站上只有你看得到，站长的后台里也没有；提交审核后站长能看到提交的那一版。站长维护服务器和数据库，技术上能接触到存储的内容。',
      'Drafts you haven’t submitted are visible only to you on the site, and they don’t appear in the site owner’s admin pages either. Once you submit a post for review, the site owner can see the version you submitted. The site owner maintains the server and database and can technically access what is stored.',
    ],
  ])('编辑页说明署名 / 给其他作者的 %s', (key, chinese, english) => {
    const name = '{name}'
    expect(write('zh', key, { name }, false)).toBe(chinese)
    expect(write('en', key, { name }, false)).toBe(english)
  })

  it('写作页面的英文界面 / 代入的值原样出现，不再展开', () => {
    expect(write('en', 'lastSaved', { time: '{time} $&' })).toBe('Last saved {time} $&')
    expect(write('zh', 'lastSaved', { time: '12:00' })).toBe('上次保存 12:00')
  })

  // Sentences as they read before the queue and the image processing stored keys instead.
  it.each<[WriteKey, string, Record<string, number>?]>([
    ['unsupportedType', '只支持 JPEG、PNG、WebP、GIF'],
    ['animatedNotGif', '会动的图片只支持 GIF'],
    ['sourceTooLarge', '原文件超过 40 MB，请缩小后再传'],
    ['gifTooLarge', 'GIF 超过 5 MB，请换一张小一点的'],
    ['resultTooLarge', '处理后还是超过 5 MB，请换一张'],
    ['cannotDraw', '这张图太大，处理不了，请缩小后再传'],
    ['cannotRead', '这个浏览器读不了这种图片，请换成 JPG 或 PNG'],
    ['noConnection', '网络断了'],
    ['slowTimeout', '网速太慢，超时了'],
    ['serverBroke', '服务器出了问题'],
    ['bodyTooLongForImage', '正文太长，插不进图片'],
    ['signInRequired', '需要登录'],
    ['dailyLimit', '今天已传满 50 张，明天 00:00 后恢复', { n: 50 }],
  ])('写作页面的英文界面 / 中文与原句逐字相同：%s', (key, sentence, values) => {
    expect(write('zh', key, values)).toBe(sentence)
  })
})
