// @vitest-environment node
// 凭据不外泄 / 页面与脚本里没有服务密钥（环境变量与导入守卫一层）
// 认证页面之外的界面不调用博客自己的账号接口（D20）
import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

// Two levels up from src/lib/auth-api/ → src/
const SRC_DIR = join(import.meta.dirname, '../..')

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

// Directories that must not import @/lib/api-client (paths relative to SRC_DIR = src/)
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
  it('自检：扫描涵盖正确的 src 根目录，lib/auth-api/client.ts 在扫描结果中', () => {
    // Proves the scan root is src/, not src/lib/ — it must find files under lib/auth-api/
    const relPaths = allFiles.map((f) => relative(SRC_DIR, f))
    expect(relPaths).toContain('lib/auth-api/client.ts')
    // Also verify app/ and components/ would be covered when they exist
    // (they already exist in the bootstrap skeleton)
    expect(relPaths.some((p) => p.startsWith('app/'))).toBe(true)
  })

  it('认证页面之外的界面不调用博客自己的账号接口（D20）', () => {
    // Self-check: a synthetic file under src/app importing @/lib/api-client would be detected
    const fakeAppFile = join(SRC_DIR, 'app', 'page.ts')
    const badContent =
      "import { healthz } from '@/lib/api-client'\nexport default function Page() {}"
    const isFakeRestricted = NO_API_CLIENT_DIRS.some(
      (d) => fakeAppFile.startsWith(d + '/') || fakeAppFile === d,
    )
    expect(isFakeRestricted, 'src/app/page.ts should be in the restricted set').toBe(true)
    expect(badContent.includes('@/lib/api-client')).toBe(true)

    // Real scan (skip test files — they may contain the string in self-check samples)
    const violations: string[] = []
    for (const file of allFiles) {
      if (file.endsWith('.test.ts') || file.endsWith('.test.tsx')) continue
      const isRestricted = NO_API_CLIENT_DIRS.some((d) => file.startsWith(d + '/') || file === d)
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
    // Self-check: a "use client" file importing @/lib/auth-api would be detected
    const badClientLine = '"use client"'
    const badClientBody = `${badClientLine}\nimport { getAuthApi } from '@/lib/auth-api'`
    const firstLine = badClientBody.split('\n')[0] ?? ''
    expect(firstLine.includes('use client'), 'first-line directive check works').toBe(true)
    expect(
      SERVER_MODULES.some((m) => badClientBody.includes(m)),
      'server module detection works on bad sample',
    ).toBe(true)

    // Real scan
    const violations: string[] = []
    for (const file of allFiles) {
      // Skip test files — they may reference module paths as strings
      if (file.endsWith('.test.ts') || file.endsWith('.test.tsx')) continue
      const content = readFileSync(file, 'utf-8')
      // Check only the first line for the directive to avoid false positives from inline strings
      const fl = content.split('\n')[0] ?? ''
      if (!fl.includes('use client')) continue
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
    // Self-check: a source file containing NEXT_PUBLIC_ would be flagged
    const badSample = 'const key = process.env.NEXT_PUBLIC_AUTH_KEY'
    expect(badSample.includes('NEXT_PUBLIC_')).toBe(true)

    // Real scan (excludes test files)
    const violations: string[] = []
    for (const file of allFiles) {
      if (file.endsWith('.test.ts') || file.endsWith('.test.tsx')) continue
      const content = readFileSync(file, 'utf-8')
      if (content.includes('NEXT_PUBLIC_')) {
        violations.push(relative(SRC_DIR, file))
      }
    }
    expect(violations, `Files containing NEXT_PUBLIC_: ${violations.join(', ')}`).toEqual([])
  })

  it('AUTH_API_SERVICE_KEY 只出现在 lib/config/env.ts 与测试文件里', () => {
    // Self-check: a source file containing AUTH_API_SERVICE_KEY would be flagged
    const badSample = 'const key = process.env.AUTH_API_SERVICE_KEY'
    expect(badSample.includes('AUTH_API_SERVICE_KEY')).toBe(true)

    // Real scan
    const violations: string[] = []
    for (const file of allFiles) {
      // Allow test files
      if (file.endsWith('.test.ts') || file.endsWith('.test.tsx')) continue
      const relPath = relative(SRC_DIR, file)
      // Allow lib/config/env.ts (relative to SRC_DIR = src/)
      if (relPath === 'lib/config/env.ts') continue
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
