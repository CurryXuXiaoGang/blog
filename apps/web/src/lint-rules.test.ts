import { resolve } from 'node:path'
import { ESLint } from 'eslint'
import { beforeAll, describe, expect, it } from 'vitest'

// WEB_ROOT points to apps/web/ so ESLint loads eslint.config.mjs from there
const WEB_ROOT = resolve(__dirname, '..')

describe('ESLint rules', () => {
  let eslint: ESLint

  // 首次加载约 2200 个依赖模块，实测冷时 127 秒，所以在钩子里单独计时，用例仍用默认超时。
  // .ts 与 .tsx 各跑一次，把两类文件用到的依赖都加载掉。
  beforeAll(async () => {
    eslint = new ESLint({ cwd: WEB_ROOT })
    await eslint.lintText('const x: any = 1;\n', {
      filePath: resolve(WEB_ROOT, 'src/components/Warmup.ts'),
    })
    await eslint.lintText(
      "export function W() { void fetch('/x'); return <img src=\"x.png\" dangerouslySetInnerHTML={{ __html: '' }} /> }\n",
      { filePath: resolve(WEB_ROOT, 'src/components/Warmup.tsx') },
    )
  }, 300_000)

  it('any：src 下的 any 报错', async () => {
    const results = await eslint.lintText('const x: any = 1;\n', {
      filePath: resolve(WEB_ROOT, 'src/components/Test.ts'),
    })
    const ruleIds = results.flatMap((r) => r.messages.map((m) => m.ruleId))
    expect(ruleIds).toContain('@typescript-eslint/no-explicit-any')
  })

  it('fetch：组件内直接 fetch 报错', async () => {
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
    const code = "export async function ok() { return fetch('/x') }\n"
    const results = await eslint.lintText(code, {
      filePath: resolve(WEB_ROOT, 'src/lib/ok.ts'),
    })
    const ruleIds = results.flatMap((r) => r.messages.map((m) => m.ruleId))
    expect(ruleIds).not.toContain('no-restricted-globals')
    expect(ruleIds).not.toContain('no-restricted-properties')
  })

  it('no-danger：dangerouslySetInnerHTML 报错', async () => {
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
    const code = 'export function NoAlt() { return <img src="x.png" /> }\n'
    const results = await eslint.lintText(code, {
      filePath: resolve(WEB_ROOT, 'src/components/NoAlt.tsx'),
    })
    const ruleIds = results.flatMap((r) => r.messages.map((m) => m.ruleId))
    expect(ruleIds).toContain('jsx-a11y/alt-text')
  })

  describe('写作页面的英文界面：源码里不许写死中文', () => {
    const chineseReports = async (code: string, file: string) => {
      const results = await eslint.lintText(code, { filePath: resolve(WEB_ROOT, file) })
      return results
        .flatMap((r) => r.messages)
        .filter((m) => m.ruleId === 'no-restricted-syntax')
        .map((m) => m.line)
    }

    it.each([
      ['字符串', "export const a = '保存'\n"],
      ['模板', 'export const a = (n: number) => `${n} 张`\n'],
      ['JSX 文字', 'export function A() {\n  return <p>保存</p>\n}\n'],
      ['JSX 属性', 'export function A() {\n  return <p title="保存">x</p>\n}\n'],
      ['全角标点', "export const a = 'a，b'\n"],
      ['中文标点', "export const a = 'a。'\n"],
      ['转义写法', 'export const a = `\\u4fdd`\n'],
    ])('%s 报一次', async (_name, code) => {
      expect(await chineseReports(code, 'src/components/Chinese.tsx')).toHaveLength(1)
    })

    it('src/lib 下的其他文件同样报错', async () => {
      expect(await chineseReports("export const a = '保存'\n", 'src/lib/other.ts')).toHaveLength(1)
    })

    it('注释里的中文不报', async () => {
      const code = [
        '// 注释，。',
        '/* 注释 */',
        'export function A() {',
        '  return <p>{/* 注释 */}x</p>',
        '}',
        '',
      ].join('\n')
      expect(await chineseReports(code, 'src/components/Comment.tsx')).toEqual([])
    })

    it.each([
      'src/lib/i18n/messages.ts',
      'src/features/post-authoring/messages.ts',
      'src/app/subscribe/messages.ts',
      'src/components/Some.test.ts',
      'src/components/Some.test.tsx',
    ])('%s 不报', async (file) => {
      expect(await chineseReports("export const a = '保存'\n", file)).toEqual([])
    })

    // 订阅页只放开文字表，同目录的页面和组件照旧要报
    it.each(['src/app/subscribe/page.tsx', 'src/app/subscribe/SubscribeText.tsx'])(
      '%s 照旧报错',
      async (file) => {
        expect(await chineseReports("export const a = '保存'\n", file)).toHaveLength(1)
      },
    )
  })

  it('排除：src/lib/api-client 下的文件被忽略', async () => {
    const ignored = await eslint.isPathIgnored(resolve(WEB_ROOT, 'src/lib/api-client/index.ts'))
    expect(ignored).toBe(true)
  })
})
