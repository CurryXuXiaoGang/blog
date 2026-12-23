// @vitest-environment node
// W4b: smoke test for the standalone stub CLI process.
import { describe, it, expect } from 'vitest'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { join } from 'node:path'
import type { ChildProcess } from 'node:child_process'

const CLI_PATH = join(import.meta.dirname, 'cli.ts')

async function getFreePort(): Promise<number> {
  return new Promise((resolve) => {
    const srv = createServer()
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address()
      const port = typeof addr === 'object' && addr ? addr.port : 4101
      srv.close(() => resolve(port))
    })
  })
}

async function waitForStartup(proc: ChildProcess, timeout = 8000): Promise<string> {
  return new Promise((resolve, reject) => {
    let output = ''
    const timer = setTimeout(
      () => reject(new Error(`Startup timeout after ${timeout}ms. Output: ${output}`)),
      timeout,
    )
    proc.stdout?.on('data', (chunk: Buffer) => {
      output += chunk.toString()
      if (output.includes('http://127.0.0.1:')) {
        clearTimeout(timer)
        resolve(output)
      }
    })
    proc.stderr?.on('data', (chunk: Buffer) => {
      output += chunk.toString()
    })
    proc.on('error', (err) => {
      clearTimeout(timer)
      reject(err)
    })
    proc.on('exit', (code) => {
      clearTimeout(timer)
      if (code !== null && code !== 0) {
        reject(new Error(`Process exited with code ${code}. Output: ${output}`))
      }
    })
  })
}

async function waitForExit(proc: ChildProcess, timeout = 5000): Promise<number | null> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Exit timeout')), timeout)
    proc.on('exit', (code) => {
      clearTimeout(timer)
      resolve(code)
    })
  })
}

describe('W4b / stub:auth CLI 冒烟测试', () => {
  it('W4b: 启动、发码、注册成功、打印请求行不含密钥值与 token、SIGTERM 退出', async () => {
    const port = await getFreePort()
    const serviceKey = 'cli-smoke-test-secret-key-xyz123'

    const proc = spawn('node', [CLI_PATH], {
      env: {
        ...process.env,
        STUB_PORT: String(port),
        AUTH_API_SERVICE_KEY: serviceKey,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    })

    let allOutput = ''
    proc.stdout?.on('data', (chunk: Buffer) => {
      allOutput += chunk.toString()
    })
    proc.stderr?.on('data', (chunk: Buffer) => {
      allOutput += chunk.toString()
    })

    // Wait for startup line
    await waitForStartup(proc)
    const baseUrl = `http://127.0.0.1:${port}/api`

    // 1. POST send-code
    const sendCodeRes = await fetch(`${baseUrl}/auth/email/send-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Service-Key': serviceKey },
      body: JSON.stringify({ email: 'smoke@example.com', purpose: 'register' }),
    })
    expect(sendCodeRes.status).toBe(200)

    // 2. POST register with fixed code 123456 and letters+digits password
    const registerRes = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Service-Key': serviceKey },
      body: JSON.stringify({
        email: 'smoke@example.com',
        code: '123456',
        password: 'abc12345',
        nickname: '小艾',
      }),
    })
    expect(registerRes.status).toBe(201)
    const registerBody = (await registerRes.json()) as {
      accessToken?: string
      refreshToken?: string
    }
    expect(typeof registerBody.accessToken).toBe('string')
    expect(typeof registerBody.refreshToken).toBe('string')

    // 3. Wait briefly for all stdout to flush
    await new Promise((r) => setTimeout(r, 100))

    // 4. Request lines show the service key only as [set], never its value, and never the token
    expect(allOutput).toContain('x-service-key=[set]')
    expect(allOutput).not.toContain(serviceKey)
    expect(allOutput).not.toContain(registerBody.accessToken)

    // 5. SIGTERM → clean exit
    proc.kill('SIGTERM')
    const exitCode = await waitForExit(proc)
    expect(exitCode).toBe(0)
  }, 20000)
})
