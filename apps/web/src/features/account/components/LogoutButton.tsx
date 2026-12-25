import { logoutAction } from '@/features/account/actions/logout'
import styles from './logout-button.module.css'

export function LogoutButton() {
  return (
    <form action={logoutAction}>
      <button type="submit" className={styles.button}>
        退出登录
      </button>
    </form>
  )
}
