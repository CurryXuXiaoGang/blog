/** The tags that are always offered, in the order they are listed (owner, 2027-01-01). */
export const CATEGORIES = [
  'AI',
  '软件',
  '硬件',
  '具身智能',
  '开发工具',
  '项目管理',
  '职场',
  '商业',
  '生活',
] as const

export type Category = (typeof CATEGORIES)[number]

const keyOf = (name: string) => name.normalize('NFKC').replace(/\s/gu, '').toLowerCase()

/** The category a tag is, however it is written; the API folds tags the same way (tags.py). */
export const categoryOf = (name: string): Category | undefined =>
  CATEGORIES.find((category) => keyOf(category) === keyOf(name))
