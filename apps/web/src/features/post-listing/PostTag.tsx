import styles from './PostList.module.css'

type Props = {
  name: string
  /** Off in the preview: the author would leave the editor. */
  linked?: boolean
}

/** A tag, in the lists and under an article's title. */
export default function PostTag({ name, linked = true }: Props) {
  const ground = <span className={styles.ground}>{name}</span>
  if (!linked) return ground
  return (
    <a className={styles.tag} href={`/tags?${new URLSearchParams({ name })}`} lang="zh-CN">
      {ground}
    </a>
  )
}
