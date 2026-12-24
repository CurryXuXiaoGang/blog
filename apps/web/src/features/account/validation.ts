export const AGREEMENT_REQUIRED_MESSAGE = '请先勾选同意《用户协议》和《隐私政策》'

// 缺失或非字符串当空值：Server Action 的入参来自可被伪造的请求
export function normalizeCode(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim() : ''
}

// 规则与「我的秘书」passwordRuleError 一致；长度检查先于字母数字检查；缺失或非字符串当空值
export function validatePassword(raw: unknown): string | null {
  const password = typeof raw === 'string' ? raw : ''
  if (password.length < 8) return '密码至少需要 8 位'
  if (password.length > 64) return '密码最多 64 位'
  if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) return '密码需要同时包含字母和数字'
  return null
}

/**
 * Returns true when `raw` (after trimming) looks like a valid email address.
 * Minimal validation: contains exactly one "@", with non-empty local part and
 * host that includes at least one ".".
 */
export function isValidEmail(raw: unknown): boolean {
  if (typeof raw !== 'string') return false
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

export function normalizeNickname(raw: string): string {
  return raw.trim()
}

// 规则与「我的秘书」parseProfileName 一致，按码点计数是为了让表情算一个字符；缺失或非字符串当空值
export function validateNickname(raw: unknown): string | null {
  const name = typeof raw === 'string' ? raw.trim() : ''
  if (name === '') return '请输入昵称'
  if (/[\p{Cc}\p{Zl}\p{Zp}]/u.test(name)) return '昵称不能包含换行'
  if ([...name].length > 20) return '昵称最多 20 个字符'
  return null
}

export function validateRegister(input: {
  agreed: boolean
  email: string
  code: string
  nickname: string
  password: string
}): { field: 'agreed' | 'email' | 'code' | 'nickname' | 'password'; message: string } | null {
  // 顺序：协议、邮箱、验证码、昵称、密码
  if (!input.agreed) {
    return { field: 'agreed', message: AGREEMENT_REQUIRED_MESSAGE }
  }
  if (!isValidEmail(input.email)) {
    return { field: 'email', message: '请输入正确的邮箱地址' }
  }
  if (!/^\d{6}$/.test(normalizeCode(input.code))) {
    return { field: 'code', message: '请输入邮箱收到的 6 位验证码' }
  }
  const nicknameError = validateNickname(input.nickname)
  if (nicknameError) {
    return { field: 'nickname', message: nicknameError }
  }
  const passwordError = validatePassword(input.password)
  if (passwordError) {
    return { field: 'password', message: passwordError }
  }
  return null
}

export function validateReset(input: {
  email: string
  code: string
  newPassword: string
}): { field: 'email' | 'code' | 'password'; message: string } | null {
  // 顺序：邮箱、验证码、新密码
  if (!isValidEmail(input.email)) {
    return { field: 'email', message: '请输入正确的邮箱地址' }
  }
  if (!/^\d{6}$/.test(normalizeCode(input.code))) {
    return { field: 'code', message: '请输入邮箱收到的 6 位验证码' }
  }
  const passwordError = validatePassword(input.newPassword)
  if (passwordError) {
    return { field: 'password', message: passwordError }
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
