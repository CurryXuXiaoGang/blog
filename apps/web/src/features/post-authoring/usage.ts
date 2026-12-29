/** 图片用量的写法与八成提示（design D28） */
import type { MediaUsage } from '@/lib/api-client'

const GB = 1024 ** 3

/** 不到 1 GB 写整数 MB，否则两位小数 GB；舍去多余位数，未满时不会显示成满 */
export function sizeText(bytes: number): string {
  if (bytes > 0 && bytes < 1024 ** 2) return '不到 1 MB'
  if (bytes < GB) return `${Math.floor(bytes / 1024 ** 2)} MB`
  return `${(Math.floor((bytes * 100) / GB) / 100).toFixed(2)} GB`
}

export function usageHints(usage: MediaUsage): string[] {
  const { totalBytes, totalLimitBytes, todayCount, dailyLimit } = usage
  return [
    ...(todayCount >= dailyLimit * 0.8 ? [`今天已传 ${todayCount} 张，上限 ${dailyLimit} 张`] : []),
    ...(totalBytes >= totalLimitBytes * 0.8
      ? [`图片已用 ${sizeText(totalBytes)}，上限 ${totalLimitBytes / GB} GB`]
      : []),
  ]
}
