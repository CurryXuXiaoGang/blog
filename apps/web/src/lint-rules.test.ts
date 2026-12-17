import { resolve } from 'node:path'
import { ESLint } from 'eslint'
import { describe, expect, it, vi } from 'vitest'

// First lintText call loads the full Next.js + a11y plugin graph (~2–4 s unloaded).
vi.setConfig({ testTimeout: 30_000 })

// WEB_ROOT points to apps/web/ so ESLint loads eslint.config.mjs from there
const WEB_ROOT = resolve(__dirname, '..')

describe('ESLint rules', () => {
  it('any：src 下的 any 报错', async () => {
    const eslint = new ESLint({ cwd: WEB_ROOT })
    const results = await eslint.lintText('const x: any = 1;\n', {
      filePath: resolve(WEB_ROOT, 'src/components/Test.ts'),
    })
    const ruleIds = results.flatMap((r) => r.messages.map((m) => m.ruleId))
    expect(ruleIds).toContain('@typescript-eslint/no-explicit-any')
  })

  it('fetch：组件内直接 fetch 报错', async () => {
    const eslint = new ESLint({ cwd: WEB_ROOT })
    const code = [
      'export function bad(): void {',
      "  void fetch('/x')",
      "  void window.fetch('/x')",
      "  void globalThis.fetch('/x')",
      '}',
      '',
    ].join('\n')
    const results = await eslint.lintText(code, {
      filePath: resolve(WEB_ROOT, 'src/components/Bad.tsx'),
    })
    const ruleIds = results.flatMap((r) => r.messages.map((m) => m.ruleId))
    expect(ruleIds).toContain('no-restricted-globals')
    expect(ruleIds).toContain('no-restricted-properties')
  })

  it('fetch：src/lib 内允许', async () => {
    const eslint = new ESLint({ cwd: WEB_ROOT })
    const code = "export async function ok() { return fetch('/x') }\n"
    const results = await eslint.lintText(code, {
      filePath: resolve(WEB_ROOT, 'src/lib/ok.ts'),
    })
    const ruleIds = results.flatMap((r) => r.messages.map((m) => m.ruleId))
    expect(ruleIds).not.toContain('no-restricted-globals')
    expect(ruleIds).not.toContain('no-restricted-properties')
  })

  it('no-danger：dangerouslySetInnerHTML 报错', async () => {
    const eslint = new ESLint({ cwd: WEB_ROOT })
    const code = [
      'export function Danger({ html }: { html: string }) {',
      '  return <div dangerouslySetInnerHTML={{ __html: html }} />',
      '}',
      '',
    ].join('\n')
    const results = await eslint.lintText(code, {
      filePath: resolve(WEB_ROOT, 'src/components/Danger.tsx'),
    })
    const ruleIds = results.flatMap((r) => r.messages.map((m) => m.ruleId))
    expect(ruleIds).toContain('react/no-danger')
  })

  it('jsx-a11y：缺 alt 的 img 报错', async () => {
    const eslint = new ESLint({ cwd: WEB_ROOT })
    const code = 'export function NoAlt() { return <img src="x.png" /> }\n'
    const results = await eslint.lintText(code, {
      filePath: resolve(WEB_ROOT, 'src/components/NoAlt.tsx'),
    })
    const ruleIds = results.flatMap((r) => r.messages.map((m) => m.ruleId))
    expect(ruleIds).toContain('jsx-a11y/alt-text')
  })

  it('排除：src/lib/api-client 下的文件被忽略', async () => {
    const eslint = new ESLint({ cwd: WEB_ROOT })
    const ignored = await eslint.isPathIgnored(resolve(WEB_ROOT, 'src/lib/api-client/index.ts'))
    expect(ignored).toBe(true)
  })
})
