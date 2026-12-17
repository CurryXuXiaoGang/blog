import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, it, expect } from 'vitest'

const SRC_DIR = join(import.meta.dirname, '..')

function findCssFiles(dir: string): string[] {
  const results: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name)
    if (entry.isDirectory()) {
      results.push(...findCssFiles(fullPath))
    } else if (entry.name.endsWith('.css') && entry.name !== 'tokens.css') {
      results.push(fullPath)
    }
  }
  return results
}

describe('样式约束', () => {
  it('样式文件不写死颜色与像素字号', () => {
    // Self-test: verify the regexes can actually detect bad patterns
    const badColorSample = 'a { color: #ff0000; }'
    const badRgbSample = 'a { color: rgb(255, 0, 0); }'
    const badRgbaSample = 'a { color: rgba(255, 0, 0, 1); }'
    const badHslSample = 'a { color: hsl(0, 100%, 50%); }'
    const badFontSizePxSample = 'a { font-size: 14px; }'

    expect(/#[0-9a-fA-F]{3,6}/.test(badColorSample)).toBe(true)
    expect(/\brgb\(/.test(badRgbSample)).toBe(true)
    expect(/\brgba\(/.test(badRgbaSample)).toBe(true)
    expect(/\bhsl\(/.test(badHslSample)).toBe(true)
    expect(/font-size\s*:\s*[\d.]+px/.test(badFontSizePxSample)).toBe(true)

    // Now check actual CSS files
    const cssFiles = findCssFiles(SRC_DIR)

    for (const file of cssFiles) {
      const content = readFileSync(file, 'utf-8')
      const relPath = relative(SRC_DIR, file)

      expect(content, `${relPath} contains hardcoded #hex color`).not.toMatch(/#[0-9a-fA-F]{3,6}/)
      expect(content, `${relPath} contains hardcoded rgb()`).not.toMatch(/\brgb\(/)
      expect(content, `${relPath} contains hardcoded rgba()`).not.toMatch(/\brgba\(/)
      expect(content, `${relPath} contains hardcoded hsl()`).not.toMatch(/\bhsl\(/)
      expect(content, `${relPath} contains px font-size`).not.toMatch(/font-size\s*:\s*[\d.]+px/)
    }
  })
})
