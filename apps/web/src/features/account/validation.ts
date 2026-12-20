/**
 * Returns true when `raw` (after trimming) looks like a valid email address.
 * Minimal validation: contains exactly one "@", with non-empty local part and
 * host that includes at least one ".".
 */
export function isValidEmail(raw: string): boolean {
  const trimmed = raw.trim()
  const atIndex = trimmed.indexOf('@')
  if (atIndex <= 0) return false

  const local = trimmed.slice(0, atIndex)
  const host = trimmed.slice(atIndex + 1)

  if (!local || !host) return false
  if (!host.includes('.')) return false
  // Host must have something before and after the dot
  const dotIndex = host.lastIndexOf('.')
  if (dotIndex === 0 || dotIndex === host.length - 1) return false

  return true
}

export function validateLogin(input: { email: string; password: string }): {
  email?: string
  password?: string
} {
  const errors: { email?: string; password?: string } = {}

  if (!isValidEmail(input.email)) {
    errors['email'] = '请输入正确的邮箱地址'
  }

  if (!input.password) {
    errors['password'] = '请输入密码'
  }

  return errors
}
