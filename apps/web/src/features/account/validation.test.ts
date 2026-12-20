import { describe, it, expect } from 'vitest'
import { isValidEmail, validateLogin } from './validation'

describe('邮箱密码登录 / 注册输入校验', () => {
  describe('isValidEmail', () => {
    it('首尾空格不影响格式校验（邮箱大小写与空格不影响登录）', () => {
      expect(isValidEmail('  alice@example.com ')).toBe(true)
    })

    it('缺少 TLD 时返回 false', () => {
      expect(isValidEmail('alice@')).toBe(false)
      expect(isValidEmail('alice@example')).toBe(false)
    })

    it('缺少 @ 时返回 false', () => {
      expect(isValidEmail('aliceexample.com')).toBe(false)
    })

    it('有效邮箱返回 true', () => {
      expect(isValidEmail('alice@example.com')).toBe(true)
    })
  })

  describe('validateLogin', () => {
    it('邮箱为空时返回邮箱提示（输入为空时不发请求）', () => {
      const result = validateLogin({ email: '', password: 'x' })
      expect(result.email).toBe('请输入正确的邮箱地址')
      expect(result.password).toBeUndefined()
    })

    it('邮箱格式错误（如 alice@）时返回邮箱提示', () => {
      const result = validateLogin({ email: 'alice@', password: 'x' })
      expect(result.email).toBe('请输入正确的邮箱地址')
    })

    it('密码为空时返回密码提示（输入为空时不发请求）', () => {
      const result = validateLogin({ email: 'alice@example.com', password: '' })
      expect(result.email).toBeUndefined()
      expect(result.password).toBe('请输入密码')
    })

    it('邮箱和密码均合法时返回空对象', () => {
      const result = validateLogin({ email: 'alice@example.com', password: 'abc12345' })
      expect(result.email).toBeUndefined()
      expect(result.password).toBeUndefined()
    })
  })
})
