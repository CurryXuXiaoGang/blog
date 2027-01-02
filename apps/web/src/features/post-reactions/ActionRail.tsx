import { shortCount } from '@/lib/count'
import RailButton from './RailButton'
import RailLoader from './RailLoader'
import styles from './rail.module.css'
import { readText } from './readMessages'

const ICONS = {
  like: 'M7.5 10.5V20H4v-9.5zM7.5 10.5 11.5 3c1.7 0 2.6 1.1 2.6 2.7v3.8h4.7c1.3 0 2.2 1.1 1.9 2.4l-1.4 6.4c-.2 1-1.1 1.7-2.1 1.7H7.5',
  favorite: 'm12 3.5 2.6 5.4 5.9.8-4.3 4.1 1.1 5.9-5.3-2.9-5.3 2.9 1.1-5.9-4.3-4.1 5.9-.8z',
  share: 'M13.5 5.5 21 12l-7.5 6.5v-4c-5 0-8 1.5-10.5 4.5.5-5.5 4-9.5 10.5-9.8z',
}

/* Filled by the stylesheet when pressed: the state is not told by colour alone. */
const icon = (path: string) => (
  <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true">
    <path d={path} />
  </svg>
)

type Props = {
  slug: string
  /** null: likes are switched off, or could not be read. */
  likes: number | null
  /** What sharing hands on. */
  url: string
  title: string
}

/**
 * The article's action buttons. They are drawn here, on the server, in both languages, so that the
 * browser does not download what only draws them (design D3).
 */
export default function ActionRail({ slug, likes, url, title }: Props) {
  const icons = { like: icon(ICONS.like), favorite: icon(ICONS.favorite), share: icon(ICONS.share) }
  // Until their scripts are here the buttons cannot be used.
  const shell = (lang: 'zh' | 'en') => {
    const words = readText[lang]
    return {
      ...words,
      readFailed: <span>{words.readFailed}</span>,
      actions: likes !== null && (
        <>
          <RailButton
            action="like"
            icon={icons.like}
            label={`${words.like} ${likes.toLocaleString('en-US')}`}
            count={shortCount(likes)}
            waiting
          />
          <RailButton action="favorite" icon={icons.favorite} label={words.favorite} waiting />
        </>
      ),
      share: <RailButton action="share" icon={icons.share} label={words.share} waiting />,
    }
  }
  return (
    <RailLoader
      look={styles.rail!}
      slug={slug}
      likes={likes}
      icons={icons}
      sharing={{ url, title, icon: icons.share }}
      shells={{ zh: shell('zh'), en: shell('en') }}
    />
  )
}
