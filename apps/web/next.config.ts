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

  // Standalone output is opt-in; the Dockerfile activates it via NEXT_OUTPUT=standalone.
  // Conditional spread avoids assigning `output: undefined` which would
  // violate the strict NextConfig type.
  ...(process.env['NEXT_OUTPUT'] === 'standalone' ? { output: 'standalone' } : {}),

  async headers() {
    return [
      {
        // Apply HSTS to every route so browsers enforce HTTPS after first visit.
        // No includeSubDomains/preload — matches the spec requirement exactly.
        source: '/:path*',
        headers: [{ key: 'Strict-Transport-Security', value: 'max-age=31536000' }],
      },
    ]
  },
}

export default nextConfig
