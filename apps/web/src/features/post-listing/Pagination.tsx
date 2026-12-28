import styles from './PostList.module.css'

export default function Pagination({ page, pages }: { page: number; pages: number }) {
  if (pages <= 1) return null
  return (
    <nav className={styles.pagination} aria-label="分页">
      {page > 1 && (
        <a className={styles.pageStep} href={`/?page=${page - 1}`}>
          上一页
        </a>
      )}
      <span>第 {page} 页</span>
      {page < pages && (
        <a className={styles.pageStep} href={`/?page=${page + 1}`}>
          下一页
        </a>
      )}
    </nav>
  )
}
