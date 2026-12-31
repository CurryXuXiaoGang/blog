/** 图片用量的写法与八成提示（design D28） */
import type { MediaUsage } from '@/lib/api-client'
import type { Translate } from './useWriteText'

const GB = 1024 ** 3

/** 不到 1 GB 写整数 MB，否则两位小数 GB；舍去多余位数，未满时不会显示成满 */
export function sizeText(bytes: number, t: Translate): string {
  if (bytes > 0 && bytes < 1024 ** 2) return t('under1MB')
  return wholeSize(bytes)
}

/** 1 MB 及以上两种语言写法相同：要存进状态里的大小用它 */
export function wholeSize(bytes: number): string {
  if (bytes < GB) return `${Math.floor(bytes / 1024 ** 2)} MB`
  return `${(Math.floor((bytes * 100) / GB) / 100).toFixed(2)} GB`
}

/** A limit is a round number: whole GB as "2 GB", anything else in MB (design D11). */
export function limitText(bytes: number): string {
  return bytes % GB === 0 ? `${bytes / GB} GB` : `${Math.floor(bytes / 1024 ** 2)} MB`
}

export function usageHints(usage: MediaUsage, t: Translate): string[] {
  const { totalBytes, totalLimitBytes, todayCount, dailyLimit } = usage
  return [
    ...(todayCount >= dailyLimit * 0.8
      ? [t('uploadsToday', { n: todayCount, m: dailyLimit })]
      : []),
    ...(totalBytes >= totalLimitBytes * 0.8
      ? [t('imagesUse', { used: sizeText(totalBytes, t), limit: limitText(totalLimitBytes) })]
      : []),
  ]
}
