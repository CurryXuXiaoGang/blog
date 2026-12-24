import { describe, it, expect } from 'vitest'
import {
  isValidEmail,
  validateLogin,
  validateNickname,
  validateRegister,
  normalizeCode,
  validatePassword,
  validateReset,
} from './validation'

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

describe('注册输入校验', () => {
  it('密码过短（abc1234，7 位）→ 密码至少需要 8 位', () => {
    const result = validateRegister({
      agreed: true,
      email: 'alice@example.com',
      code: '123456',
      nickname: '小艾',
      password: 'abc1234',
    })
    expect(result).toEqual({ field: 'password', message: '密码至少需要 8 位' })
  })

  it('密码缺少数字（abcdefgh）→ 密码需要同时包含字母和数字', () => {
    const result = validateRegister({
      agreed: true,
      email: 'alice@example.com',
      code: '123456',
      nickname: '小艾',
      password: 'abcdefgh',
    })
    expect(result).toEqual({ field: 'password', message: '密码需要同时包含字母和数字' })
  })

  it('密码超过 64 位（65 个字符含字母与数字）→ 密码最多 64 位', () => {
    // 65 chars: 'a1' + 63 'a's
    const password = 'a1' + 'a'.repeat(63)
    expect(password.length).toBe(65)
    const result = validateRegister({
      agreed: true,
      email: 'alice@example.com',
      code: '123456',
      nickname: '小艾',
      password,
    })
    expect(result).toEqual({ field: 'password', message: '密码最多 64 位' })
  })

  it('验证码不是 6 位数字（12345）→ 请输入邮箱收到的 6 位验证码', () => {
    const result = validateRegister({
      agreed: true,
      email: 'alice@example.com',
      code: '12345',
      nickname: '小艾',
      password: 'abc12345',
    })
    expect(result).toEqual({ field: 'code', message: '请输入邮箱收到的 6 位验证码' })
  })

  it('邮箱格式错误（alice@）→ 请输入正确的邮箱地址', () => {
    const result = validateRegister({
      agreed: true,
      email: 'alice@',
      code: '123456',
      nickname: '小艾',
      password: 'abc12345',
    })
    expect(result).toEqual({ field: 'email', message: '请输入正确的邮箱地址' })
  })

  it('多个问题只提示第一个：邮箱 alice@、验证码 123、密码 abc → 只返回邮箱问题', () => {
    const result = validateRegister({
      agreed: true,
      email: 'alice@',
      code: '123',
      nickname: '',
      password: 'abc',
    })
    expect(result).toEqual({ field: 'email', message: '请输入正确的邮箱地址' })
  })

  it('未勾选协议且其余都错时返回 agreed 字段', () => {
    const result = validateRegister({
      agreed: false,
      email: 'alice@',
      code: '123',
      nickname: '小艾',
      password: 'abc',
    })
    expect(result?.field).toBe('agreed')
    expect(result?.message).toBe('请先勾选同意《用户协议》和《隐私政策》')
  })
})

describe('注册输入校验 / 昵称', () => {
  it.each<[string, string | null]>([
    ['', '请输入昵称'],
    ['   ', '请输入昵称'],
    [String.fromCodePoint(0x3000), '请输入昵称'],
    [String.fromCodePoint(0x00a0), '请输入昵称'],
    ['小艾', null],
    [' 小艾 ', null],
    ['小 艾', null],
    ['汉'.repeat(20), null],
    ['😀'.repeat(20), null],
    ['汉'.repeat(21), '昵称最多 20 个字符'],
    ['😀'.repeat(21), '昵称最多 20 个字符'],
    ['小' + String.fromCodePoint(0x2028) + '艾', '昵称不能包含换行'],
    ['小' + String.fromCodePoint(0x2029) + '艾', '昵称不能包含换行'],
    ['小\n艾', '昵称不能包含换行'],
    ['小\t艾', '昵称不能包含换行'],
    ['小' + String.fromCodePoint(0x0085) + '艾', '昵称不能包含换行'],
    ['小' + String.fromCodePoint(0x007f) + '艾', '昵称不能包含换行'],
    [String.fromCodePoint(0x0085), '昵称不能包含换行'],
    ['汉'.repeat(10) + String.fromCodePoint(0x2028) + '汉'.repeat(11), '昵称不能包含换行'],
    ['小艾' + String.fromCodePoint(0x2028), null],
    [String.fromCodePoint(0x2028) + '小艾', null],
  ])('validateNickname(%p) → %s', (raw, expected) => {
    expect(validateNickname(raw)).toBe(expected)
  })
})

describe('注册输入校验 / 缺失或非字符串的字段按空值处理', () => {
  it.each<[string, unknown]>([
    ['undefined', undefined],
    ['null', null],
    ['数字', 123],
    ['数组', ['小艾']],
    ['对象', { name: '小艾' }],
  ])('validateNickname(%s) → 请输入昵称，不抛异常', (_label, raw) => {
    expect(validateNickname(raw)).toBe('请输入昵称')
  })

  it.each<[string, unknown]>([
    ['undefined', undefined],
    ['null', null],
    ['数字', 123],
    ['数组', ['alice@example.com']],
  ])('isValidEmail(%s) → false，不抛异常', (_label, raw) => {
    expect(isValidEmail(raw)).toBe(false)
  })

  it('validateRegister 入参没有 nickname → { field: nickname, message: 请输入昵称 }', () => {
    const input = {
      agreed: true,
      email: 'alice@example.com',
      code: '123456',
      password: 'Abc12345!',
    } as unknown as Parameters<typeof validateRegister>[0]
    expect(validateRegister(input)).toEqual({ field: 'nickname', message: '请输入昵称' })
  })

  it('validateRegister 入参没有 email → { field: email, message: 请输入正确的邮箱地址 }', () => {
    const input = {
      agreed: true,
      code: '123456',
      nickname: '小艾',
      password: 'Abc12345!',
    } as unknown as Parameters<typeof validateRegister>[0]
    expect(validateRegister(input)).toEqual({ field: 'email', message: '请输入正确的邮箱地址' })
  })

  it('validateLogin 入参没有 email → 邮箱提示，不抛异常', () => {
    const input = { password: 'x' } as unknown as Parameters<typeof validateLogin>[0]
    expect(validateLogin(input).email).toBe('请输入正确的邮箱地址')
  })

  it.each<[string, unknown]>([
    ['undefined', undefined],
    ['null', null],
    ['数字', 123456],
    ['数组', ['123456']],
    ['对象', { code: '123456' }],
  ])('normalizeCode(%s) → 空字符串，不抛异常', (_label, raw) => {
    expect(normalizeCode(raw)).toBe('')
  })

  it.each<[string, unknown]>([
    ['undefined', undefined],
    ['null', null],
    ['数字', 12345678],
    ['数组', ['Abc12345']],
    ['对象', { password: 'Abc12345' }],
  ])('validatePassword(%s) → 密码至少需要 8 位，不抛异常', (_label, raw) => {
    expect(validatePassword(raw)).toBe('密码至少需要 8 位')
  })

  it('validateReset 入参没有 code → { field: code, message: 请输入邮箱收到的 6 位验证码 }', () => {
    const input = {
      email: 'alice@example.com',
      newPassword: 'Newpass123',
    } as unknown as Parameters<typeof validateReset>[0]
    expect(validateReset(input)).toEqual({
      field: 'code',
      message: '请输入邮箱收到的 6 位验证码',
    })
  })

  it('validateReset 入参没有 newPassword → { field: password, message: 密码至少需要 8 位 }', () => {
    const input = {
      email: 'alice@example.com',
      code: '123456',
    } as unknown as Parameters<typeof validateReset>[0]
    expect(validateReset(input)).toEqual({ field: 'password', message: '密码至少需要 8 位' })
  })

  it('validateRegister 入参没有 code → { field: code, message: 请输入邮箱收到的 6 位验证码 }', () => {
    const input = {
      agreed: true,
      email: 'alice@example.com',
      nickname: '小艾',
      password: 'Abc12345!',
    } as unknown as Parameters<typeof validateRegister>[0]
    expect(validateRegister(input)).toEqual({
      field: 'code',
      message: '请输入邮箱收到的 6 位验证码',
    })
  })

  it('validateRegister 入参没有 password → { field: password, message: 密码至少需要 8 位 }', () => {
    const input = {
      agreed: true,
      email: 'alice@example.com',
      code: '123456',
      nickname: '小艾',
    } as unknown as Parameters<typeof validateRegister>[0]
    expect(validateRegister(input)).toEqual({ field: 'password', message: '密码至少需要 8 位' })
  })
})

describe('注册输入校验 / validateRegister 含昵称', () => {
  it('邮箱错误且昵称为空 → field: email', () => {
    const result = validateRegister({
      agreed: true,
      email: 'alice@',
      code: '123456',
      nickname: '',
      password: 'Abc12345!',
    })
    expect(result?.field).toBe('email')
  })

  it('验证码错误且昵称为空 → field: code', () => {
    const result = validateRegister({
      agreed: true,
      email: 'alice@example.com',
      code: '12345',
      nickname: '',
      password: 'Abc12345!',
    })
    expect(result?.field).toBe('code')
  })

  it('昵称为空且密码 abc → { field: nickname, message: 请输入昵称 }', () => {
    const result = validateRegister({
      agreed: true,
      email: 'alice@example.com',
      code: '123456',
      nickname: '',
      password: 'abc',
    })
    expect(result).toEqual({ field: 'nickname', message: '请输入昵称' })
  })

  it('全部合格 → null', () => {
    const result = validateRegister({
      agreed: true,
      email: 'alice@example.com',
      code: '123456',
      nickname: '小艾',
      password: 'Abc12345!',
    })
    expect(result).toBeNull()
  })
})

describe('重置密码输入校验', () => {
  describe('validatePassword', () => {
    it('abc1234（7 位）→ 密码至少需要 8 位', () => {
      expect(validatePassword('abc1234')).toBe('密码至少需要 8 位')
    })
    it('abcdefgh（无数字）→ 密码需要同时包含字母和数字', () => {
      expect(validatePassword('abcdefgh')).toBe('密码需要同时包含字母和数字')
    })
    it('65 位含字母数字 → 密码最多 64 位', () => {
      const pw = 'a1' + 'a'.repeat(63)
      expect(pw.length).toBe(65)
      expect(validatePassword(pw)).toBe('密码最多 64 位')
    })
    it('Abc12345（8 位）→ null', () => {
      expect(validatePassword('Abc12345')).toBeNull()
    })
    it('64 位含字母数字 → null', () => {
      const pw = 'a1' + 'a'.repeat(62)
      expect(pw.length).toBe(64)
      expect(validatePassword(pw)).toBeNull()
    })
  })

  describe('validateReset', () => {
    const validBase = { email: 'alice@example.com', code: '123456', newPassword: 'Abc12345' }

    it('邮箱 alice@ → { field: email, message: 请输入正确的邮箱地址 }', () => {
      expect(validateReset({ ...validBase, email: 'alice@' })).toEqual({
        field: 'email',
        message: '请输入正确的邮箱地址',
      })
    })

    it('验证码 12345 → 验证码提示', () => {
      expect(validateReset({ ...validBase, code: '12345' })).toEqual({
        field: 'code',
        message: '请输入邮箱收到的 6 位验证码',
      })
    })
    it('验证码 12345a → 验证码提示', () => {
      expect(validateReset({ ...validBase, code: '12345a' })).toEqual({
        field: 'code',
        message: '请输入邮箱收到的 6 位验证码',
      })
    })
    it("验证码 '123 456' → 验证码提示", () => {
      expect(validateReset({ ...validBase, code: '123 456' })).toEqual({
        field: 'code',
        message: '请输入邮箱收到的 6 位验证码',
      })
    })
    it('验证码 6 个空格 → 验证码提示', () => {
      expect(validateReset({ ...validBase, code: '      ' })).toEqual({
        field: 'code',
        message: '请输入邮箱收到的 6 位验证码',
      })
    })

    it('新密码 abc1234（7 位）→ { field: password, message: 密码至少需要 8 位 }', () => {
      expect(validateReset({ ...validBase, newPassword: 'abc1234' })).toEqual({
        field: 'password',
        message: '密码至少需要 8 位',
      })
    })
    it('新密码 abcdefgh（无数字）→ { field: password, message: 密码需要同时包含字母和数字 }', () => {
      expect(validateReset({ ...validBase, newPassword: 'abcdefgh' })).toEqual({
        field: 'password',
        message: '密码需要同时包含字母和数字',
      })
    })
    it('新密码 65 位含字母数字 → { field: password, message: 密码最多 64 位 }', () => {
      const pw = 'a1' + 'a'.repeat(63)
      expect(validateReset({ ...validBase, newPassword: pw })).toEqual({
        field: 'password',
        message: '密码最多 64 位',
      })
    })

    it('Abc12345（8 位）→ null', () => {
      expect(validateReset(validBase)).toBeNull()
    })
    it('64 位含字母数字 → null', () => {
      const pw = 'a1' + 'a'.repeat(62)
      expect(validateReset({ ...validBase, newPassword: pw })).toBeNull()
    })

    it('邮箱 alice@、验证码 123、密码 abc 同时出错 → 只返回邮箱提示', () => {
      expect(validateReset({ email: 'alice@', code: '123', newPassword: 'abc' })).toEqual({
        field: 'email',
        message: '请输入正确的邮箱地址',
      })
    })
  })
})

describe('验证码前后的空白被去掉', () => {
  describe('normalizeCode', () => {
    it("' 123456 ' → '123456'", () => {
      expect(normalizeCode(' 123456 ')).toBe('123456')
    })
    it("'　123456 '（全角空格）→ '123456'", () => {
      expect(normalizeCode('　123456 ')).toBe('123456')
    })
    it("'123 456' → '123 456'（中间空格不动）", () => {
      expect(normalizeCode('123 456')).toBe('123 456')
    })
  })

  it("validateReset 对 ' 123456 ' 通过验证码检查", () => {
    expect(
      validateReset({ email: 'alice@example.com', code: ' 123456 ', newPassword: 'Abc12345' }),
    ).toBeNull()
  })
  it("validateReset 对 '　123456 ' 通过验证码检查", () => {
    expect(
      validateReset({
        email: 'alice@example.com',
        code: '　123456 ',
        newPassword: 'Abc12345',
      }),
    ).toBeNull()
  })
  it("validateReset 对 '123 456' 返回验证码提示", () => {
    expect(
      validateReset({ email: 'alice@example.com', code: '123 456', newPassword: 'Abc12345' }),
    ).toEqual({ field: 'code', message: '请输入邮箱收到的 6 位验证码' })
  })
  it('validateReset 对 6 个空格返回验证码提示', () => {
    expect(
      validateReset({ email: 'alice@example.com', code: '      ', newPassword: 'Abc12345' }),
    ).toEqual({ field: 'code', message: '请输入邮箱收到的 6 位验证码' })
  })

  it("validateRegister 对 ' 123456 ' 通过验证码检查", () => {
    expect(
      validateRegister({
        agreed: true,
        email: 'alice@example.com',
        code: ' 123456 ',
        nickname: '小艾',
        password: 'Abc12345',
      }),
    ).toBeNull()
  })
  it("validateRegister 对 '　123456 ' 通过验证码检查", () => {
    expect(
      validateRegister({
        agreed: true,
        email: 'alice@example.com',
        code: '　123456 ',
        nickname: '小艾',
        password: 'Abc12345',
      }),
    ).toBeNull()
  })
  it("validateRegister 对 '123 456' 返回验证码提示", () => {
    expect(
      validateRegister({
        agreed: true,
        email: 'alice@example.com',
        code: '123 456',
        nickname: '小艾',
        password: 'Abc12345',
      }),
    ).toEqual({ field: 'code', message: '请输入邮箱收到的 6 位验证码' })
  })
  it('validateRegister 对 6 个空格返回验证码提示', () => {
    expect(
      validateRegister({
        agreed: true,
        email: 'alice@example.com',
        code: '      ',
        nickname: '小艾',
        password: 'Abc12345',
      }),
    ).toEqual({ field: 'code', message: '请输入邮箱收到的 6 位验证码' })
  })
})
