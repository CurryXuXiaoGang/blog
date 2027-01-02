// eslint.config.mjs — ESLint 9 flat config
// Use createRequire to load CJS packages in the same module cache as eslint-config-next,
// avoiding "plugin defined twice with different instances" errors (arch.md §4, D12).
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

const nextCoreWebVitals = require('eslint-config-next/core-web-vitals')
const nextTypescript = require('eslint-config-next/typescript')
const jsxA11y = require('eslint-plugin-jsx-a11y')
const reactHooks = require('eslint-plugin-react-hooks')

// 中文与全角标点
const CHINESE = '/[\\u3000-\\u303f\\u4e00-\\u9fff\\uff00-\\uffef]/'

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
  // 界面文字一律走文字表，写死的中文在英文界面里会原样露出来。
  // flat config 里同名规则后者整条覆盖前者：再加 no-restricted-syntax 要并进这一条。
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: [
      '**/*.test.{ts,tsx}',
      'src/lib/categories.ts',
      'src/lib/category-labels.ts',
      'src/lib/i18n/messages.ts',
      'src/features/post-authoring/messages.ts',
      'src/features/blog-admin/messages.ts',
      'src/features/blog-admin/entryMessages.ts',
      'src/features/post-listing/messages.ts',
      'src/features/post-listing/categoryLabels.ts',
      'src/features/post-listing/sortText.ts',
      'src/features/post-listing/rankingText.ts',
      'src/features/author-follows/followText.ts',
      'src/features/post-reactions/messages.ts',
      'src/features/post-reactions/readMessages.ts',
      'src/features/reader-data/messages.ts',
      'src/app/subscribe/messages.ts',
      'src/features/open-writing/messages.ts',
      'src/features/open-writing/guidelines.ts',
      'src/lib/page-descriptions.ts',
    ],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...[
          `Literal[value=${CHINESE}]`,
          `TemplateElement[value.cooked=${CHINESE}]`,
          `JSXText[value=${CHINESE}]`,
        ].map((selector) => ({
          selector,
          message: '界面文字不写死中文，请放进文字表（messages.ts）',
        })),
      ],
    },
  },
]

export default config
