// eslint.config.mjs — ESLint 9 flat config
// Use createRequire to load CJS packages in the same module cache as eslint-config-next,
// avoiding "plugin defined twice with different instances" errors (arch.md §4, D12).
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

const nextCoreWebVitals = require('eslint-config-next/core-web-vitals')
const nextTypescript = require('eslint-config-next/typescript')
const jsxA11y = require('eslint-plugin-jsx-a11y')
const reactHooks = require('eslint-plugin-react-hooks')

const config = [
  // Global ignores (D17, arch.md §9: explicit, not implicit)
  {
    ignores: [
      'node_modules/**',
      '.next/**',
      'coverage/**',
      'playwright-report/**',
      'test-results/**',
      'src/lib/api-client/**',
      '.worktrees/**',
      '.superpowers/**',
      '.sdd/**',
      '.claude/**',
      '.agents/**',
    ],
  },
  // Next.js: React, Next.js, TypeScript basics, react-hooks, jsx-a11y subset
  ...nextCoreWebVitals,
  // Next.js TypeScript: typescript-eslint recommended
  ...nextTypescript,
  // jsx-a11y recommended rules (full set, overrides eslint-config-next's subset);
  // plugin is already registered by nextCoreWebVitals above, so only add rules here
  { rules: jsxA11y.flatConfigs.recommended.rules },
  // react-hooks recommended rules (plugin already registered by nextCoreWebVitals)
  { rules: reactHooks.configs.recommended.rules },
  // Project rules: arch.md §4 (禁 any, 禁 fetch in components, 禁 dangerouslySetInnerHTML)
  {
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      'react/no-danger': 'error',
      // 组件内不散落 fetch (arch.md §4: all backend calls go through the generated client)
      'no-restricted-globals': [
        'error',
        {
          name: 'fetch',
          message: '组件内不散落 fetch，请通过 src/lib/ 下的接口客户端调用后端',
        },
      ],
      'no-restricted-properties': [
        'error',
        {
          object: 'window',
          property: 'fetch',
          message: '组件内不散落 fetch，请通过 src/lib/ 下的接口客户端调用后端',
        },
        {
          object: 'globalThis',
          property: 'fetch',
          message: '组件内不散落 fetch，请通过 src/lib/ 下的接口客户端调用后端',
        },
      ],
    },
  },
  // Allow fetch inside src/lib/** (接口客户端本身可以调 fetch)
  {
    files: ['src/lib/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-globals': 'off',
      'no-restricted-properties': 'off',
    },
  },
  // Allow fetch inside src/testing/** (替身和测试辅助文件需要直接调用 fetch)
  {
    files: ['src/testing/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-globals': 'off',
      'no-restricted-properties': 'off',
    },
  },
]

export default config
