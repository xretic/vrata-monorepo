// SPDX-License-Identifier: Apache-2.0
// ADR-0020, top to bottom. `src/app/` is Next.js routing and stands above all of them.
const FSD_LAYERS = ['_app', '_pages', 'widgets', 'features', 'entities', 'shared'];
const FSD_SLICED = '(_pages|widgets|features|entities)';

/**
 * Architectural import rules (docs/architecture/overview.md#code-structure-modules-not-services).
 * These rules are part of the security model: they keep secrets and server internals out of
 * frontend apps. Changing them is a red-zone change.
 *
 * @type {import('dependency-cruiser').IConfiguration}
 */
module.exports = {
  forbidden: [
    ...FSD_LAYERS.map((layer, index) => ({
      name: `fsd-${layer}-imports-down`,
      comment: `Feature-Sliced Design (ADR-0020): ${layer} may import only the layers below it.`,
      severity: 'error',
      from: { path: `^apps/(login|console)/src/${layer}/` },
      to: { path: `^apps/[^/]+/src/(${['app', ...FSD_LAYERS.slice(0, index)].join('|')})/` },
    })),
    {
      name: 'fsd-no-cross-slice',
      comment: 'Slices of one layer do not import each other (ADR-0020).',
      severity: 'error',
      from: { path: `^apps/(login|console)/src/${FSD_SLICED}/([^/]+)/` },
      to: { path: '^apps/$1/src/$2/', pathNot: '^apps/$1/src/$2/$3/' },
    },
    {
      name: 'fsd-public-api',
      comment: 'A slice is imported through its index.ts (ADR-0020).',
      severity: 'error',
      from: { path: '^apps/(login|console)/src/([^/]+)/([^/]+)' },
      to: {
        path: `^apps/$1/src/${FSD_SLICED}/[^/]+/`,
        pathNot: [`^apps/$1/src/${FSD_SLICED}/[^/]+/index\\.ts$`, '^apps/$1/src/$2/$3/'],
      },
    },
    {
      name: 'server-code-from-routes-only',
      comment:
        'src/server/ is imported by routes and by server components in _pages; lower layers get data as props or from a route handler (ADR-0020).',
      severity: 'error',
      from: { path: '^apps/(login|console)/src/(_app|widgets|features|entities|shared)/' },
      to: { path: '^apps/[^/]+/src/server/' },
    },
    {
      name: 'no-app-to-app',
      comment: 'Apps are deployables; they share code only through packages.',
      severity: 'error',
      from: { path: '^apps/([^/]+)/' },
      to: { path: '^apps/([^/]+)/', pathNot: '^apps/$1/' },
    },
    {
      name: 'core-no-ee',
      comment:
        'The Apache-2.0 core must build and run without the enterprise code in ee/ (ADR-0012). Enterprise code plugs into core extension points; the core never imports it.',
      severity: 'error',
      // Enterprise code is any repository directory named ee/ (NOTICE) or an @vrata/ee-*
      // package. ee/ folders inside third-party packages in node_modules are not ours.
      from: { path: '^(apps|packages)/', pathNot: '(^|/)ee/' },
      to: {
        path: ['(^|/)ee/', 'node_modules/@vrata/ee-'],
        pathNot: 'node_modules/(?!@vrata/ee-)',
      },
    },
    {
      name: 'frontend-no-server-internals',
      comment:
        'login, console, demo-rp and ui must not import db, crypto, domain, egress or server-kit (ADR-0013: zero-secret presentation layer).',
      severity: 'error',
      from: { path: '^(apps/(login|console|demo-rp)|packages/ui)/' },
      to: {
        path: [
          '^packages/(db|crypto|domain|egress|server-kit)/',
          'node_modules/@vrata/(db|crypto|domain|egress|server-kit)/',
        ],
      },
    },
    {
      name: 'domain-is-pure',
      comment: 'packages/domain contains no I/O.',
      severity: 'error',
      from: { path: '^packages/domain/' },
      to: {
        path: [
          '^packages/(db|egress|config|logger)/',
          'node_modules/@vrata/(db|egress|config|logger)/',
          '^(node:)?(fs|net|http|https|child_process|dgram|dns|tls)$',
          'node_modules/(pg|drizzle-orm|undici|bullmq)/',
        ],
      },
    },
    {
      name: 'extensions-is-pure',
      comment:
        'packages/extensions only defines extension points and the registry: no I/O and no runtime dependencies besides @vrata/contracts types (ADR-0014). Node built-ins count as I/O.',
      severity: 'error',
      from: { path: '^packages/extensions/src/', pathNot: '\\.test\\.ts$' },
      to: {
        dependencyTypes: [
          'core',
          'npm',
          'npm-dev',
          'npm-optional',
          'npm-peer',
          'npm-no-pkg',
          'npm-unknown',
        ],
        pathNot: ['node_modules/@vrata/contracts/', '^packages/contracts/'],
      },
    },
    {
      name: 'crypto-minimal-deps',
      comment: 'packages/crypto depends only on Node built-ins (ADR-0011, ADR-0019).',
      severity: 'error',
      from: { path: '^packages/crypto/src/' },
      to: {
        dependencyTypes: [
          'npm',
          'npm-dev',
          'npm-optional',
          'npm-peer',
          'npm-no-pkg',
          'npm-unknown',
        ],
        pathNot: ['node_modules/(vitest|fast-check|@vitest)/'],
      },
    },
    {
      name: 'no-node-crypto-outside-crypto-package',
      comment: 'All cryptography goes through @vrata/crypto (docs/security/cryptography.md).',
      severity: 'error',
      from: { path: '^(apps|packages)/', pathNot: '^packages/crypto/' },
      to: { path: '^(node:)?crypto$' },
    },
    {
      name: 'testing-not-in-production',
      comment: '@vrata/testing is for tests only.',
      severity: 'error',
      from: {
        path: '^(apps|packages)/[^/]+/src/',
        pathNot: ['\\.test\\.tsx?$', '^packages/testing/'],
      },
      to: { path: ['^packages/testing/', 'node_modules/@vrata/testing/'] },
    },
    {
      name: 'test-code-not-in-production',
      comment:
        'Tests and test-support/ are exempt from the outbound HTTP ban (@vrata/eslint-config), so shipped code must not import them.',
      severity: 'error',
      from: {
        path: '^(apps|packages)/[^/]+/src/',
        pathNot: ['\\.test\\.[cm]?[jt]sx?$', '/src/test-support/'],
      },
      to: { path: ['\\.test\\.[cm]?[jt]sx?$', '/src/test-support/'] },
    },
    {
      name: 'no-circular',
      severity: 'error',
      from: {},
      to: { circular: true },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '(dist|\\.next|coverage)/' },
    tsPreCompilationDeps: true,
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default', 'types'],
      mainFields: ['module', 'main', 'types'],
    },
    reporterOptions: {
      text: { highlightFocused: true },
    },
  },
};
