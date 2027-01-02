// @vitest-environment node
/**
 * The e2e helpers' calls to the fake login service (e2e/auth.ts), against a small server that
 * drops connections on demand. It lives here because Vitest only collects tests under src/.
 */
import { createServer, type Server } from 'node:http'
import type { AddressInfo, Socket } from 'node:net'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

type Answer = 'ok' | 'close' | 'reset' | 'cut-body' | 500

let server: Server
let answers: Answer[] = []
let requests: string[] = []
let refreshCount: () => Promise<number>
let resetFakeAuth: () => Promise<void>

beforeEach(async () => {
  requests = []
  server = createServer((request, response) => {
    requests.push(`${request.method} ${request.url}`)
    const answer = answers.shift() ?? 'ok'
    const socket = request.socket as Socket
    if (answer === 'close') return void socket.destroy()
    if (answer === 'reset') return void socket.resetAndDestroy()
    if (answer === 'cut-body') {
      response.writeHead(200, { 'Content-Length': '100' })
      return void response.write('{', () => socket.destroy())
    }
    response.writeHead(answer === 'ok' ? 200 : answer).end('{"count":3}')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  // The fake service's own port may be held by an e2e run on this machine.
  vi.stubEnv('E2E_FAKE_AUTH_URL', `http://127.0.0.1:${(server.address() as AddressInfo).port}`)
  vi.resetModules()
  ;({ refreshCount, resetFakeAuth } = await import('../e2e/auth'))
})

afterEach(async () => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  server.closeAllConnections()
  await new Promise((resolve) => server.close(resolve))
})

it.each(['close', 'reset', 'cut-body'] as const)(
  'sends the request again when the connection is dropped (%s)',
  async (drop) => {
    answers = [drop]
    await expect(refreshCount()).resolves.toBe(3)
    expect(requests).toEqual(['GET /e2e/refresh-count', 'GET /e2e/refresh-count'])
  },
)

// A real socket need not report a drop under this code, so it is put in by hand.
it('sends the request again on ECONNRESET', async () => {
  const dropped = new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } })
  const send = vi
    .fn()
    .mockRejectedValueOnce(dropped)
    .mockResolvedValueOnce(Response.json({ count: 3 }))
  vi.stubGlobal('fetch', send)
  await expect(refreshCount()).resolves.toBe(3)
  expect(send).toHaveBeenCalledTimes(2)
})

it('sends a POST again with its method', async () => {
  answers = ['close']
  await resetFakeAuth()
  expect(requests).toEqual(['POST /e2e/reset', 'POST /e2e/reset'])
})

it('gives up when the second connection is dropped too', async () => {
  answers = ['close', 'close']
  await expect(resetFakeAuth()).rejects.toMatchObject({ cause: { code: 'UND_ERR_SOCKET' } })
  expect(requests).toHaveLength(2)
})

it('does not send again after an answer that is not 2xx', async () => {
  answers = [500]
  await expect(resetFakeAuth()).rejects.toThrow('返回 500')
  expect(requests).toHaveLength(1)
})

it('does not send again after any other failure', async () => {
  const refused = new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } })
  const send = vi.fn().mockRejectedValue(refused)
  vi.stubGlobal('fetch', send)
  await expect(resetFakeAuth()).rejects.toBe(refused)
  expect(send).toHaveBeenCalledTimes(1)
})
