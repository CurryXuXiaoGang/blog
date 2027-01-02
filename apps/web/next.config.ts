import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  // Repo agent guidance is governed by CLAUDE.md; keep generated agent
  // instructions out of the working tree so `git status` stays clean after
  // `make dev` / `next dev`.  next dev writes apps/web/AGENTS.md when
  // agentRules is true (default) and experimental.agentUpgrade is not false.
  agentRules: false,
  experimental: {
    agentUpgrade: false,
  },

  // src/proxy.ts handles trailing slashes: article addresses keep theirs.
  skipTrailingSlashRedirect: true,

  // next/image is only used for local thumbnails of images being uploaded, each `unoptimized`.
  // Its optimizing endpoint logs the address in the `url` parameter when the backend is down,
  // and that one has no '?' to cut at; off, the endpoint answers 404.
  images: { unoptimized: true },

  // Standalone output is opt-in; the Dockerfile activates it via NEXT_OUTPUT=standalone.
  // Conditional spread avoids assigning `output: undefined` which would
  // violate the strict NextConfig type.
  ...(process.env['NEXT_OUTPUT'] === 'standalone' ? { output: 'standalone' } : {}),

  // Metadata goes into <head> for every client, not only the bots Next knows by name: the link
  // previews of Feishu and WeChat are not among them (design D7).
  htmlLimitedBots: /.*/,

  // 接口、图片、站点地图与订阅源请求转给任务内的后端；只列这几条，后端的其他地址不经站点暴露。
  // next build / next dev 启动时读取 API_INTERNAL_URL。
  async rewrites() {
    const api = process.env['API_INTERNAL_URL'] ?? 'http://127.0.0.1:8000'
    return [
      { source: '/api/v1/:path*', destination: `${api}/api/v1/:path*` },
      { source: '/api/readyz', destination: `${api}/readyz` },
      // the address posts keep in their text (design D2)
      { source: '/media/:name', destination: `${api}/api/v1/media/:name` },
      { source: '/sitemap.xml', destination: `${api}/api/v1/sitemap.xml` },
      { source: '/feed.xml', destination: `${api}/api/v1/feed.xml` },
    ]
  },

  async headers() {
    return [
      {
        // Apply HSTS to every route so browsers enforce HTTPS after first visit.
        // No includeSubDomains/preload — matches the spec requirement exactly.
        source: '/:path*',
        headers: [{ key: 'Strict-Transport-Security', value: 'max-age=31536000' }],
      },
      // Why: these pages act with the login of the author or the reader (/me erases data), so no
      // page may frame them.
      ...[
        '/write',
        '/write/edit',
        '/write/images',
        '/write/profile',
        '/write/data',
        '/me',
        '/following',
      ].map((source) => ({
        source,
        headers: [{ key: 'Content-Security-Policy', value: "frame-ancestors 'none'" }],
      })),
    ]
  },
}

export default nextConfig
