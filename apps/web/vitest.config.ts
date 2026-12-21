import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

const __dirname = dirname(fileURLToPath(import.meta.url))

export default defineConfig({
  plugins: [react()],
  test: {
    // globals: true exposes `jest` as a vi alias for RTL/jest-dom compat.
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./vitest.setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    exclude: [
      'e2e/**',
      'node_modules/**',
      '.next/**',
      'coverage/**',
      'playwright-report/**',
      'test-results/**',
      '.worktrees/**',
      '.superpowers/**',
      '.sdd/**',
      '.claude/**',
      '.agents/**',
    ],
  },
  resolve: {
    alias: {
      // R4: @/* alias configured via resolve.alias (no extra dependency)
      '@': resolve(__dirname, 'src'),
    },
  },
})
