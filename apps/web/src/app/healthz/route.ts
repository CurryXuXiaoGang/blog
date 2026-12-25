/**
 * Health check endpoint — no external service dependencies.
 * Proves: 站点提供不依赖外部服务的健康检查
 */

export function GET(): Response {
  return Response.json({ status: 'ok' }, { headers: { 'Cache-Control': 'no-store' } })
}
