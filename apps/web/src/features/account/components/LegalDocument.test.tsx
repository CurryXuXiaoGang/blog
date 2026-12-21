import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render } from '@testing-library/react'
import React from 'react'
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import type { AuthApi } from '@/lib/auth-api'

// ── Mocks ─────────────────────────────────────────────────────────────────

vi.mock('@/lib/auth-api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/auth-api')>('@/lib/auth-api')
  return { ...actual, getAuthApi: vi.fn() }
})

vi.mock('@/lib/session/next', () => ({
  getCallContext: vi.fn().mockResolvedValue({ clientIp: null }),
}))

// RetryLink uses next/navigation — mock for jsdom
vi.mock('next/navigation', () => ({
  usePathname: () => '/legal/terms',
  useSearchParams: () => new URLSearchParams(''),
}))

import { getAuthApi } from '@/lib/auth-api'

beforeEach(() => {
  vi.clearAllMocks()
})

// ── 协议页面 / 从注册页打开协议 ──────────────────────────────────────────────

describe('协议页面 / 从注册页打开协议', () => {
  it('渲染版本号「2026-12-03」与正文，LegalDocument 自身不含 h1', async () => {
    vi.mocked(getAuthApi).mockReturnValue({
      legalDocument: vi.fn().mockResolvedValue({
        ok: true,
        value: { version: '2026-12-03', html: '<p>协议正文内容</p>' },
      }),
    } as unknown as AuthApi)

    const { LegalDocument } = await import('./LegalDocument')
    const element = await LegalDocument({ kind: 'terms' })
    const { getByText, queryAllByRole } = render(element as React.ReactElement)

    // Version is shown
    expect(getByText(/2026-12-03/)).toBeInTheDocument()
    // Body content is shown
    expect(getByText('协议正文内容')).toBeInTheDocument()
    // LegalDocument itself must not render an h1 (the page renders the h1)
    expect(queryAllByRole('heading', { level: 1 })).toHaveLength(0)
  })
})

// ── 协议页面 / 协议内容无法加载（竞态兜底）─────────────────────────────────

describe('协议页面 / 协议内容无法加载（竞态兜底）', () => {
  it('API 失败时渲染失败说明与重试链接', async () => {
    vi.mocked(getAuthApi).mockReturnValue({
      legalDocument: vi.fn().mockResolvedValue({
        ok: false,
        error: { kind: 'unavailable', status: null, message: '服务暂时不可用，请稍后重试' },
      }),
    } as unknown as AuthApi)

    const { LegalDocument } = await import('./LegalDocument')
    const element = await LegalDocument({ kind: 'terms' })
    const { getByText } = render(element as React.ReactElement)

    expect(getByText(/协议内容暂时无法加载，请稍后重试/)).toBeInTheDocument()
    expect(getByText('重试')).toBeInTheDocument()
  })
})

// ── dangerouslySetInnerHTML 扫描 ─────────────────────────────────────────

describe('D20 / dangerouslySetInnerHTML 扫描', () => {
  it('src 下只有 LegalDocument.tsx 含 dangerouslySetInnerHTML，且有带理由的 eslint-disable-next-line 注释', () => {
    // Three levels up: components/ → account/ → features/ → src/
    const SRC_DIR = join(import.meta.dirname, '../../..')

    function findTsFiles(dir: string): string[] {
      const results: string[] = []
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const fullPath = join(dir, entry.name)
        if (
          entry.isDirectory() &&
          !['node_modules', '.next', 'e2e', 'coverage', 'playwright-report'].includes(entry.name)
        ) {
          results.push(...findTsFiles(fullPath))
        } else if (entry.name.endsWith('.tsx') || entry.name.endsWith('.ts')) {
          results.push(fullPath)
        }
      }
      return results
    }

    const allFiles = findTsFiles(SRC_DIR)
    const violations: string[] = []
    const legalDocPath = join(import.meta.dirname, 'LegalDocument.tsx')

    for (const file of allFiles) {
      if (file.endsWith('.test.ts') || file.endsWith('.test.tsx')) continue
      const content = readFileSync(file, 'utf-8')
      if (!content.includes('dangerouslySetInnerHTML')) continue
      if (file !== legalDocPath) {
        violations.push(relative(SRC_DIR, file))
      } else {
        // The disable comment must include a reason after " -- "
        expect(content).toMatch(/eslint-disable-next-line react\/no-danger -- .+/)
      }
    }

    expect(
      violations,
      `Files with dangerouslySetInnerHTML outside LegalDocument.tsx: ${violations.join(', ')}`,
    ).toEqual([])
  })
})
