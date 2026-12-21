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

export function validateRegister(input: {
  agreed: boolean
  email: string
  code: string
  password: string
}): { field: 'agreed' | 'email' | 'code' | 'password'; message: string } | null {
  // 顺序：协议、邮箱、验证码、密码
  if (!input.agreed) {
    return { field: 'agreed', message: '请先勾选同意《用户协议》和《隐私政策》' }
  }
  if (!isValidEmail(input.email)) {
    return { field: 'email', message: '请输入正确的邮箱地址' }
  }
  if (!/^\d{6}$/.test(input.code)) {
    return { field: 'code', message: '请输入邮箱收到的 6 位验证码' }
  }
  // 长度检查先于字母数字检查
  if (input.password.length < 8) {
    return { field: 'password', message: '密码至少需要 8 位' }
  }
  if (input.password.length > 64) {
    return { field: 'password', message: '密码最多 64 位' }
  }
  if (!/[a-zA-Z]/.test(input.password) || !/[0-9]/.test(input.password)) {
    return { field: 'password', message: '密码需要同时包含字母和数字' }
  }
  return null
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
