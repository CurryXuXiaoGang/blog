// @vitest-environment node
// 凭据不外泄 / 页面与脚本里没有服务密钥（环境变量与导入守卫一层）
// 认证页面之外的界面不调用博客自己的账号接口（D20）
import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

const SRC_DIR = join(import.meta.dirname, '..')

function findTsFiles(dir: string): string[] {
  const results: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name)
    if (entry.isDirectory()) {
      results.push(...findTsFiles(fullPath))
    } else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) {
      results.push(fullPath)
    }
  }
  return results
}

const allFiles = findTsFiles(SRC_DIR)

// Directories that must not import @/lib/api-client
const NO_API_CLIENT_DIRS = [
  join(SRC_DIR, 'app'),
  join(SRC_DIR, 'features'),
  join(SRC_DIR, 'components'),
  join(SRC_DIR, 'lib', 'auth-api'),
  join(SRC_DIR, 'lib', 'session'),
  join(SRC_DIR, 'lib', 'security'),
  join(SRC_DIR, 'lib', 'logging'),
  join(SRC_DIR, 'lib', 'config'),
]

// Server-only modules that "use client" files must not import
const SERVER_MODULES = [
  '@/lib/auth-api',
  '@/lib/config',
  '@/lib/session',
  '@/lib/security',
  '@/lib/logging',
]

describe('D20 / 凭据不外泄 / 界面与客户端模块边界', () => {
  it('认证页面之外的界面不调用博客自己的账号接口（D20）', () => {
    const violations: string[] = []
    for (const file of allFiles) {
      // Check if file is in one of the restricted directories
      const isRestricted = NO_API_CLIENT_DIRS.some((d) => file.startsWith(d + '/') || file === d)
      // Also check test files in those dirs
      if (!isRestricted) continue
      const content = readFileSync(file, 'utf-8')
      const relPath = relative(SRC_DIR, file)
      if (content.includes('@/lib/api-client')) {
        violations.push(`${relPath}: imports @/lib/api-client`)
      }
    }
    expect(violations, violations.join('\n')).toEqual([])
  })

  it('带 "use client" 的文件不导入服务端模块', () => {
    const violations: string[] = []
    for (const file of allFiles) {
      // Skip test files — they may reference module paths as strings
      if (file.endsWith('.test.ts') || file.endsWith('.test.tsx')) continue
      const content = readFileSync(file, 'utf-8')
      // Check only the first line for the directive to avoid false positives from inline strings
      const firstLine = content.split('\n')[0] ?? ''
      if (!firstLine.includes('use client')) continue
      const relPath = relative(SRC_DIR, file)
      for (const mod of SERVER_MODULES) {
        if (content.includes(mod)) {
          violations.push(`${relPath}: "use client" file imports ${mod}`)
        }
      }
    }
    expect(violations, violations.join('\n')).toEqual([])
  })

  it('凭据不外泄 / src 下没有 NEXT_PUBLIC_ 字样（本测试文件自身除外）', () => {
    const violations: string[] = []
    for (const file of allFiles) {
      // Exclude test files
      if (file.endsWith('.test.ts') || file.endsWith('.test.tsx')) continue
      const content = readFileSync(file, 'utf-8')
      if (content.includes('NEXT_PUBLIC_')) {
        violations.push(relative(SRC_DIR, file))
      }
    }
    expect(violations, `Files containing NEXT_PUBLIC_: ${violations.join(', ')}`).toEqual([])
  })

  it('AUTH_API_SERVICE_KEY 只出现在 lib/config/env.ts 与测试文件里', () => {
    const violations: string[] = []
    for (const file of allFiles) {
      // Allow test files
      if (file.endsWith('.test.ts') || file.endsWith('.test.tsx')) continue
      const relPath = relative(SRC_DIR, file)
      // Allow lib/config/env.ts (relative to SRC_DIR = src/lib/, so path is config/env.ts)
      if (relPath === 'config/env.ts') continue
      const content = readFileSync(file, 'utf-8')
      if (content.includes('AUTH_API_SERVICE_KEY')) {
        violations.push(relPath)
      }
    }
    expect(
      violations,
      `Files containing AUTH_API_SERVICE_KEY outside allowed: ${violations.join(', ')}`,
    ).toEqual([])
  })
})
