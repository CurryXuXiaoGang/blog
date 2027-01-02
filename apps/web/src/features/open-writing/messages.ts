// The words of the open-writing pages (design「页面文字」), in one place and out of the table every
// public page downloads.
import type { Lang } from '@/lib/i18n/lang'

export const zh = {
  guidelinesTitle: '作者守则',
  guidelinesVersion: '版本日期：{date}',
  // the title of the start page, its button and the browser tab
  start: '开始写作',
  note: '站长通过你的第一篇文章后，笔名、主页地址和简介会一起公开。',
  penName: '笔名',
  pageAddress: '主页地址',
  bio: '简介（可不填）',
  pageAddressHint:
    '例如 blog.curryxu.com/authors/linyi/。用 2 到 30 个小写字母、数字或连字符，定下以后不能改。',
  // {guidelines}, {terms} and {privacy} are links, worded below
  agreement: '我看过并同意{guidelines}、{terms}和{privacy}',
  linkGuidelines: '作者守则',
  linkTerms: '用户协议',
  linkPrivacy: '隐私政策',
  agreementRequired: '要先同意才能开始',
  handleInvalid: '地址格式不对，请照下面的要求改',
  handleTaken: '这个地址已被使用',
  handleRetired: '这个地址不能用',
  guidelinesChanged: '守则刚更新过，请重新看一遍，再勾选同意。',
  writersFull: '名额已满。有人退出后才能开始。',
  startLimit: '24 小时内最多开始 3 次，约 {n} 小时后再试。',
  // apart from startLimit for the English singular
  startLimitOne: '24 小时内最多开始 3 次，约 {n} 小时后再试。',
  tooFast: '操作太快，{n} 秒后再试',
  ownerWrites: '你是站长，不用填这张表。',
  goWrite: '去写文章',
  startFailed: '没有成功，请重试。填的内容都还在。',
}

export type OpenWritingKey = keyof typeof zh

export const en: typeof zh = {
  guidelinesTitle: 'Author guidelines',
  guidelinesVersion: 'Version date: {date}',
  start: 'Start writing',
  note: 'Your pen name, page address and bio become public once the site owner approves your first post.',
  penName: 'Pen name',
  pageAddress: 'Page address',
  bio: 'Bio (optional)',
  pageAddressHint:
    'For example, blog.curryxu.com/authors/linyi/. Use 2 to 30 lowercase letters, digits or hyphens. You can’t change it later.',
  agreement: 'I have read and agree to the {guidelines}, the {terms} and the {privacy}',
  linkGuidelines: 'author guidelines',
  linkTerms: 'Terms of Service',
  linkPrivacy: 'Privacy Policy',
  agreementRequired: 'Please agree before you start',
  handleInvalid: 'That address doesn’t fit the rule below',
  handleTaken: 'This address is taken',
  handleRetired: 'This address can’t be used',
  guidelinesChanged: 'The guidelines have just changed. Please read them again, then agree.',
  writersFull: 'All places are taken. You can start once someone leaves.',
  startLimit: 'You can start writing up to 3 times in 24 hours. Try again in about {n} hours.',
  startLimitOne: 'You can start writing up to 3 times in 24 hours. Try again in about {n} hour.',
  tooFast: 'Too many tries. Please wait a moment and try again.',
  ownerWrites: 'You own this site, so you don’t need this form.',
  goWrite: 'Go to writing',
  startFailed: 'That didn’t work. Please try again. What you typed is still here.',
}

const tables = { zh, en }

export function openWritingText(
  lang: Lang,
  key: OpenWritingKey,
  values: Record<string, string | number> = {},
): string {
  return tables[lang][key].replace(/\{(\w+)\}/g, (hole, name: string) =>
    String(values[name] ?? hole),
  )
}
