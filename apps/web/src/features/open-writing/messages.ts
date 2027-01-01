// The words of the open-writing pages (design「页面文字」), in one place and out of the table every
// public page downloads.
import type { Lang } from '@/lib/i18n/lang'

const zh = {
  guidelinesTitle: '作者守则',
  guidelinesVersion: '版本日期：{date}',
}

export type OpenWritingKey = keyof typeof zh

const en: typeof zh = {
  guidelinesTitle: 'Author guidelines',
  guidelinesVersion: 'Version date: {date}',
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
