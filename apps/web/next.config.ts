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
}

export default nextConfig
