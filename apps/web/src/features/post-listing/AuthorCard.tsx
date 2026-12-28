import styles from './HomeLayout.module.css'

export default function AuthorCard() {
  return (
    <div className={`${styles.card} ${styles.author}`}>
      {/* Not a <p>: the introduction stays the first paragraph of the page. */}
      <div className={styles.name}>curry</div>
      <p className={styles.intro}>这是 curry 的个人博客，记录技术思考与学习笔记。</p>
    </div>
  )
}
