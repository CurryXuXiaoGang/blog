import { defineConfig } from '@hey-api/openapi-ts'

// Keys used (openapi-ts 0.99.0):
//   input  — path to the OpenAPI spec (local file, no network at generation time)
//   output — object with path and postProcess (empty array disables all formatters/linters)
//   plugins — explicit list: fetch client + TypeScript types + SDK functions
//
// @hey-api/openapi-ts 0.99.0 does not collect telemetry data.
// The generated directory is excluded from ESLint and Prettier (see .prettierignore
// and eslint.config.mjs) but is included in tsc --noEmit.
export default defineConfig({
  input: '../api/openapi.json',
  output: {
    path: 'src/lib/api-client',
    postProcess: [],
  },
  plugins: ['@hey-api/client-fetch', '@hey-api/typescript', '@hey-api/sdk'],
})
