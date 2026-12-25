// Standalone auth stub — run with: node src/testing/auth-stub/cli.ts
// Requires Node 26 (native TypeScript type stripping).
// Set STUB_PORT env var to override the default port 4101.
import { startAuthStub } from './server.ts'
import type { StubRequestInfo } from './server.ts'

const rawPort = parseInt(process.env['STUB_PORT'] ?? '4101', 10)
const port = Number.isInteger(rawPort) && rawPort >= 1024 && rawPort <= 65535 ? rawPort : 4101

function formatRequest(info: StubRequestInfo): string {
  // Never print key values or tokens — only [set]/[absent] markers
  const keyMark = info.headers['x-service-key'] ? '[set]' : '[absent]'
  const authMark = info.headers['authorization'] ? '[set]' : '[absent]'
  const clientIp = info.headers['x-trusted-client-ip'] ?? '[absent]'
  return `${info.method} ${info.url} op=${info.op ?? 'unknown'} x-service-key=${keyMark} x-trusted-client-ip=${clientIp} authorization=${authMark}`
}

const stub = await startAuthStub({
  port,
  fixedCode: '123456',
  onRequest: (info) => {
    console.log(formatRequest(info))
  },
})

console.log(`Auth stub listening — base URL: ${stub.baseUrl}`)
console.log(`AUTH_API_BASE_URL=${stub.baseUrl}`)

async function shutdown(): Promise<void> {
  await stub.close()
  process.exit(0)
}

process.on('SIGINT', () => void shutdown())
process.on('SIGTERM', () => void shutdown())
