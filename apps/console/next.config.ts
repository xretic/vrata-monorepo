// SPDX-License-Identifier: Apache-2.0
import { fileURLToPath } from 'node:url';
import type { NextConfig } from 'next';

// The Docker image runs the standalone server from its monorepo path
// (infra/docker/next-app.Dockerfile), so file tracing starts at the repository root.
const repoRoot = fileURLToPath(new URL('../../', import.meta.url));

const config: NextConfig = {
  output: 'standalone',
  outputFileTracingRoot: repoRoot,
  turbopack: { root: repoRoot },
  poweredByHeader: false,
  reactStrictMode: true,
  // Our AGENTS.md files are written by hand; next dev must not add its own blocks to them.
  // Upgrades come through Renovate with the 48-hour patch SLA of ADR-0013.
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default config;
