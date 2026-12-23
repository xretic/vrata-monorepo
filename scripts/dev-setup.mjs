#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Prepares a local development environment. Safe to run repeatedly: never overwrites
// existing files. Cross-platform (macOS, Linux, Windows/WSL2).
//
//   1. .env from .env.example
//   2. .secrets/* with random values (development only!)
//   3. Valkey ACL file
//   4. Local TLS certificates with mkcert for *.localhost hosts
//   5. Turborepo telemetry off for this machine (`turbo telemetry disable`)
//
// Dev secret files and the TLS key are world-readable (0644) because containers run as different
// non-root users and Docker Compose bind-mounts secret files with host permissions.
// Production uses root-owned files with restricted modes (docs/security/secrets.md).

import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  chmodSync,
  constants,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const log = (msg) => console.log(`dev:setup  ${msg}`);

/**
 * Runs `create`, which must fail if its file exists, and tells whether it made the file. Checking
 * first and writing then would let two runs at once overwrite each other's secrets.
 */
function once(create) {
  try {
    create();
    return true;
  } catch (error) {
    if (error.code === 'EEXIST') return false;
    throw error;
  }
}
const createFile = (file, content) =>
  once(() => writeFileSync(file, content, { mode: 0o644, flag: 'wx' }));

if (!existsSync(path.join(root, 'pnpm-workspace.yaml'))) {
  console.error('Run this from the repository root.');
  process.exit(1);
}

// 1. .env
if (once(() => copyFileSync('.env.example', '.env', constants.COPYFILE_EXCL))) {
  log('created .env from .env.example');
} else {
  log('.env exists, left unchanged');
}

// 2. secrets
const secretsDir = path.join(root, '.secrets');
mkdirSync(secretsDir, { recursive: true });
const token = (bytes = 32) => randomBytes(bytes).toString('base64url');

const secrets = {
  pg_superuser: () => token(),
  pg_owner: () => token(),
  pg_idp: () => token(),
  pg_admin: () => token(),
  pg_worker: () => token(),
  valkey_password: () => token(),
  // 32-byte key-encryption key, base64 (docs/security/cryptography.md).
  kek: () => randomBytes(32).toString('base64'),
  // Newest first, one per line.
  cookie_keys: () => `${token()}\n${token()}`,
  console_client_secret: () => token(),
  console_session_key: () => randomBytes(32).toString('base64'),
  account_session_key: () => randomBytes(32).toString('base64'),
  demo_client_secret: () => token(),
};

for (const [name, generate] of Object.entries(secrets)) {
  if (createFile(path.join(secretsDir, name), `${generate()}\n`)) log(`generated .secrets/${name}`);
}

// 3. Valkey ACL: disable the default user; one application user limited to the vrata: key
//    prefix, with destructive and administrative commands removed. Every client must
//    therefore set a `vrata:` key prefix (docs/architecture/data-model.md#valkey-keys). The
//    rules are in infra/valkey/users.acl.template, for production too. The template has no
//    comments, because Valkey's ACL file format does not allow them.
const pw = readFileSync(path.join(secretsDir, 'valkey_password'), 'utf8').trim();
// ACL rules are separated by spaces: another character set could add rules of its own.
if (!/^[\w-]{32,}$/.test(pw)) {
  throw new Error('.secrets/valkey_password must be 32 or more letters, digits, _ or -');
}
const template = readFileSync(path.join(root, 'infra', 'valkey', 'users.acl.template'), 'utf8');
const acl = template.replaceAll('{{password}}', () => pw);
if (createFile(path.join(secretsDir, 'valkey.acl'), acl)) log('generated .secrets/valkey.acl');

// 4. TLS certificates for local hosts.
const certDir = path.join(root, 'infra', 'certs');
const certFile = path.join(certDir, 'localhost.pem');
const keyFile = path.join(certDir, 'localhost-key.pem');
const hosts = [
  'auth.localhost',
  'console.localhost',
  'demo.localhost',
  'mail.localhost',
  'grafana.localhost',
];

const hasMkcert = spawnSync('mkcert', ['-version'], { stdio: 'ignore' }).status === 0;
if (!hasMkcert) {
  log(
    'mkcert not found. Install it (https://github.com/FiloSottile/mkcert#installation), then re-run.',
  );
  process.exitCode = 1;
} else {
  mkdirSync(certDir, { recursive: true });
  if (!existsSync(certFile) || !existsSync(keyFile)) {
    log('installing the mkcert local CA (may ask for your password once)');
    execFileSync('mkcert', ['-install'], { stdio: 'inherit' });
    execFileSync('mkcert', ['-cert-file', certFile, '-key-file', keyFile, ...hosts], {
      stdio: 'inherit',
    });
  } else {
    log('certificates exist, left unchanged');
  }
  // mkcert makes the key readable by its owner only; Caddy's container is somebody else on Linux.
  chmodSync(keyFile, 0o644);
  const caRoot = execFileSync('mkcert', ['-CAROOT'], { encoding: 'utf8' }).trim();
  copyFileSync(path.join(caRoot, 'rootCA.pem'), path.join(certDir, 'rootCA.pem'));
  log(
    'copied mkcert root CA to infra/certs/rootCA.pem (containers trust it via NODE_EXTRA_CA_CERTS)',
  );
}

// 5. Turborepo telemetry: root scripts already disable it per run (scripts/turbo.mjs); this
//    also covers direct `pnpm exec turbo` calls on this machine.
const telemetry = spawnSync(
  process.execPath,
  [path.join(root, 'scripts', 'turbo.mjs'), 'telemetry', 'disable'],
  {
    stdio: 'ignore',
  },
);
log(
  telemetry.status === 0
    ? 'turbo telemetry disabled for this machine'
    : 'could not run turbo telemetry disable (run pnpm install first); root scripts still disable it',
);

log('done. Next: docker compose up -d');
