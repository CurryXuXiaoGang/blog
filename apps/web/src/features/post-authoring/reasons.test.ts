/** Proves: site-language / 服务器原因用界面语言 */
import { describe, expect, it } from 'vitest'
import { write, zh, type Problem, type WriteKey } from './messages'
import { fieldProblem, refusalProblem } from './reasons'
import serverReasons from './serverReasons.json'

const shown = ({ key, values }: Problem, lang: 'zh' | 'en') => write(lang, key, values)
const field = (name: string, code: string) =>
  fieldProblem({ field: name, code, message: '后端原句' })

describe('服务器原因用界面语言', () => {
  const registered = Object.entries(serverReasons as Record<string, string | null>).filter(
    (entry): entry is [string, string] => entry[1] !== null,
  )

  it.each(registered)('服务器原因用界面语言 / 「%s」的中文逐字相同', (sentence, key) => {
    expect(zh).toHaveProperty(key)
    expect(zh[key as WriteKey].replace(/\{\w+\}/g, '{}')).toBe(sentence)
  })

  it('服务器原因用界面语言 / 不认识的原因是通用说明', () => {
    for (const code of ['nope', '', 'constructor']) {
      expect(refusalProblem(code)).toEqual({ key: 'serverBroke' })
      expect(field('title', code)).toEqual({ key: 'serverBroke' })
    }
    expect(shown(refusalProblem('nope'), 'en')).toBe('Something went wrong on the server')
  })

  it.each([
    [
      'writer_leaving',
      '这位作者正在退出或注销，请稍后再试',
      'This author is leaving the blog or deleting their account. Try again in a moment',
    ],
    [
      'review_busy',
      '有别的操作正在处理这篇文章，请稍后再试',
      'Something else is being done with this post. Try again in a moment',
    ],
    [
      'profile_missing',
      '这位作者还没有填笔名，填好以后才能通过',
      'This author hasn’t set a pen name yet. You can approve this once they have.',
    ],
    [
      'profile_changed',
      '作者刚改了资料，请重新看一遍再决定',
      'The writer has just changed their profile. Please look at it again before you decide.',
    ],
    [
      'profile_busy',
      '有别的操作正在处理这份资料，请稍后再试',
      'Something else is being done with this profile. Please try again shortly.',
    ],
  ])('站长处理时不久等 / %s 的两种语言', (code, chinese, english) => {
    expect(shown(refusalProblem(code), 'zh')).toBe(chinese)
    expect(shown(refusalProblem(code), 'en')).toBe(english)
  })

  it.each(['storage_full', 'daily_limit'])(
    '服务器原因用界面语言 / 带数字的原因：%s 没有 params 时是通用说明',
    (code) => {
      expect(refusalProblem(code)).toEqual({ key: 'serverBroke' })
      expect(refusalProblem(code, {})).toEqual({ key: 'serverBroke' })
    },
  )

  it('服务器原因用界面语言 / 带数字的原因保留数字', () => {
    const full = refusalProblem('storage_full', { usedBytes: 2136746230 })
    expect(shown(full, 'en')).toBe(
      'Images use 1.99 GB (limit 2 GB). Delete unused ones; the space is freed after 30 days',
    )
    expect(shown(full, 'zh')).toBe('图片已用 1.99 GB（上限 2 GB）。删掉不用的图片，30 天后腾出空间')
    const day = refusalProblem('daily_limit', { limit: 50 })
    expect(shown(day, 'en')).toBe(
      'You’ve reached today’s limit of 50 images. Uploads resume after 00:00 tomorrow',
    )
    expect(shown(day, 'zh')).toBe('今天已传满 50 张，明天 00:00 后恢复')
  })

  it('服务器原因用界面语言 / 受邀作者的总量上限写成 MB', () => {
    const full = refusalProblem('storage_full', {
      usedBytes: 199 * 1024 ** 2,
      limitBytes: 200 * 1024 ** 2,
    })
    expect(shown(full, 'zh')).toBe(
      '图片已用 199 MB（上限 200 MB）。删掉不用的图片，30 天后腾出空间',
    )
    expect(shown(full, 'en')).toBe(
      'Images use 199 MB (limit 200 MB). Delete unused ones; the space is freed after 30 days',
    )
  })

  it('服务器原因用界面语言 / 全站满了只有固定句子', () => {
    expect(shown(refusalProblem('site_full'), 'zh')).toBe('全站图片空间已满，请联系站长')
    expect(shown(refusalProblem('site_full'), 'en')).toBe(
      'The site’s image storage is full. Contact the site owner',
    )
  })

  it.each([
    ['unsupported_type', 'Only JPEG, PNG, WebP and GIF are supported'],
    ['animated', 'Animated images must be GIF'],
    ['too_large_dimensions', 'The image dimensions are over the limit'],
    ['corrupt', 'The image file is incomplete'],
    ['too_large', 'The upload is too large'],
    ['id_in_use', 'That ID is already in use'],
    ['media_gone', 'This image can no longer be recovered'],
    ['storage_unavailable', 'Image storage is unavailable right now'],
    ['upload_busy', 'Another image is still uploading. Try again shortly'],
    ['upload_timeout', 'The connection is too slow and timed out'],
  ])('服务器原因用界面语言 / 拒绝原因 %s', (code, text) => {
    expect(shown(refusalProblem(code), 'en')).toBe(text)
  })

  it.each([
    ['title', 'required', '发布前必须填写', 'Required before publishing'],
    ['title', 'too_long', '最多 120 个字符', 'At most 120 characters'],
    ['summary', 'too_long', '最多 300 个字符', 'At most 300 characters'],
    ['slug', 'too_long', '最多 200 个字符', 'At most 200 characters'],
    ['bodyMarkdown', 'too_long', '最多 100000 个字符', 'At most 100,000 characters'],
    ['title', 'invalid_format', '含有不允许的字符', 'Contains characters that aren’t allowed'],
    [
      'slug',
      'invalid_format',
      '只能用小写字母、数字和连字符，最多 100 个字符',
      'Use lowercase letters, numbers and hyphens, up to 100 characters',
    ],
    ['slug', 'slug_taken', '这个地址已被使用', 'This address is already taken'],
    [
      'bodyMarkdown',
      'missing_image',
      '正文里有没传上去或已删除的图片',
      'The body has an image that didn’t upload or was deleted',
    ],
    ['file', 'corrupt', '图片文件不完整', 'The image file is incomplete'],
    ['tags', 'too_many', '最多 5 个标签', 'Up to 5 tags'],
    ['tags', 'too_long', '最多 30 个字符', 'At most 30 characters'],
    ['tags', 'invalid_format', '含有不允许的字符', 'Contains characters that aren’t allowed'],
    ['name', 'name_length', '笔名要 1 到 30 个字符', 'A pen name takes 1 to 30 characters'],
    ['name', 'name_invalid', '含有不允许的字符', 'Contains characters that aren’t allowed'],
    ['name', 'name_taken', '这个笔名已经有人用了', 'That pen name is already taken'],
    ['name', 'name_reserved', '这个笔名是保留名，不能使用', 'That pen name is reserved'],
    ['bio', 'bio_length', '最多 100 个字符', 'At most 100 characters'],
    ['bio', 'bio_invalid', '含有不允许的字符', 'Contains characters that aren’t allowed'],
  ])('服务器原因用界面语言 / 字段错误 %s %s', (name, code, chinese, english) => {
    expect(shown(field(name, code), 'zh')).toBe(chinese)
    expect(shown(field(name, code), 'en')).toBe(english)
  })

  // One code for both refusals: only the API's sentence tells them apart (design D8).
  it.each([
    [
      '含有控制字符',
      zh.forbiddenChars,
      '含有不允许的字符',
      'Contains characters that aren’t allowed',
    ],
    [
      '格式不对',
      zh.slugRule,
      '只能用小写字母、数字和连字符，最多 100 个字符',
      'Use lowercase letters, numbers and hyphens, up to 100 characters',
    ],
    [
      '不认识的原句',
      '后端原句',
      '只能用小写字母、数字和连字符，最多 100 个字符',
      'Use lowercase letters, numbers and hyphens, up to 100 characters',
    ],
  ])('服务器原因用界面语言 / 地址的 invalid_format：%s', (_, message, chinese, english) => {
    const problem = fieldProblem({ field: 'slug', code: 'invalid_format', message })
    expect(shown(problem, 'zh')).toBe(chinese)
    expect(shown(problem, 'en')).toBe(english)
  })

  it('服务器原因用界面语言 / 没有上限的字段说超长时是通用说明', () => {
    expect(field('body', 'too_long')).toEqual({ key: 'serverBroke' })
  })
})
