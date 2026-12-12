// SPDX-License-Identifier: Apache-2.0
import { Writable } from 'node:stream';
import { formatProblems, idpConfig, loadConfig } from '@vrata/config';
import { contribute, defineExtension, healthContributorPoint } from '@vrata/extensions';
import { createLogger, type Telemetry } from '@vrata/logger';
import { describe, expect, it, vi } from 'vitest';
import { bootstrapIdp, installShutdown, type ProcessPort } from './bootstrap.js';

// Obviously fake secrets generated at runtime (tests rules).
const fakeSecret = (label: string) => `fake-${label}-${String(Date.now())}`.padEnd(48, 'x');
const files = new Map<string, string>([
  ['/run/secrets/pg', `${fakeSecret('pg')}\n`],
  ['/run/secrets/valkey', `${fakeSecret('valkey')}\n`],
  ['/run/secrets/cookie_keys', `${fakeSecret('cookie')}\n`],
]);

function readFile(path: string): string {
  const content = files.get(path);
  if (content === undefined) throw Object.assign(new Error('missing'), { code: 'ENOENT' });
  return content;
}

const validEnv = {
  VRATA_ENV: 'development',
  VRATA_PUBLIC_AUTH_URL: 'https://auth.localhost',
  VRATA_DATABASE_HOST: 'postgres',
  VRATA_DATABASE_NAME: 'vrata',
  VRATA_DATABASE_USER: 'vrata_idp',
  VRATA_DATABASE_PASSWORD_FILE: '/run/secrets/pg',
  VRATA_VALKEY_URL: 'redis://valkey:6379',
  VRATA_VALKEY_USER: 'vrata',
  VRATA_VALKEY_PASSWORD_FILE: '/run/secrets/valkey',
  VRATA_KEK_FILE: '/run/secrets/kek',
  VRATA_COOKIE_KEYS_FILE: '/run/secrets/cookie_keys',
};

interface FakeProcess extends ProcessPort {
  readonly exits: number[];
  readonly exitCodes: number[];
  readonly stderr: string[];
  readonly logs: () => string;
  readonly handlers: Map<NodeJS.Signals, (signal: NodeJS.Signals) => void>;
}

function fakeProcess(env: Record<string, string>): FakeProcess {
  const exits: number[] = [];
  const exitCodes: number[] = [];
  const stderr: string[] = [];
  const chunks: string[] = [];
  const handlers = new Map<NodeJS.Signals, (signal: NodeJS.Signals) => void>();
  return {
    // Same loader and report as loadConfigOrExit, without touching process.env or exiting.
    loadConfig: () => {
      const result = loadConfig(idpConfig, { env, readFile });
      if (result.ok) return result.value;
      stderr.push(formatProblems(idpConfig.service, result.problems));
      return undefined;
    },
    exit: (code) => exits.push(code),
    setExitCode: (code) => exitCodes.push(code),
    onceSignal: (signal, handler) => handlers.set(signal, handler),
    logDestination: new Writable({
      write(chunk: Buffer, _encoding, callback) {
        chunks.push(chunk.toString('utf8'));
        callback();
      },
    }),
    exits,
    exitCodes,
    stderr,
    logs: () => chunks.join(''),
    handlers,
  };
}

describe('bootstrapIdp', () => {
  it('SEC-DATA-04: refuses to start with invalid configuration and prints no values', async () => {
    const proc = fakeProcess({ ...validEnv, VRATA_DATABASE_HOST: '', PORT: 'not-a-port' });
    const running = await bootstrapIdp({ extensions: [] }, proc);
    expect(running).toBeUndefined();
    expect(proc.exits).toEqual([1]);
    expect(proc.stderr.join('')).toContain('PORT');
    expect(proc.stderr.join('')).not.toContain('not-a-port');
  });

  it('logs a fatal line and exits when the extension list does not fit', async () => {
    const proc = fakeProcess(validEnv);
    const broken = defineExtension({
      name: 'broken',
      version: '1.0.0',
      requires: { entitlements: [] },
      contributes: [
        contribute(
          { ...healthContributorPoint, id: 'unknown.point' },
          {
            name: 'x',
            check: () => Promise.resolve({ status: 'up' as const }),
          },
        ),
      ],
    });
    const running = await bootstrapIdp({ extensions: [broken] }, proc);
    expect(running).toBeUndefined();
    expect(proc.exits).toEqual([1]);
    expect(proc.logs()).toContain('idp failed to start');
  });
});

describe('installShutdown', () => {
  const telemetry: Telemetry = { enabled: false, shutdown: () => Promise.resolve() };
  const logger = createLogger({ service: 'idp-test', level: 'silent' });

  it('stops, flushes telemetry and sets exit code 0 on SIGTERM', async () => {
    const proc = fakeProcess(validEnv);
    const stop = vi.fn(() => Promise.resolve());
    installShutdown({ stop }, telemetry, logger, proc);
    proc.handlers.get('SIGTERM')?.('SIGTERM');
    await vi.waitFor(() => {
      expect(proc.exitCodes).toEqual([0]);
    });
    expect(stop).toHaveBeenCalledWith('SIGTERM');
    expect(proc.handlers.has('SIGINT')).toBe(true);
  });

  it('sets exit code 1 when stopping fails', async () => {
    const proc = fakeProcess(validEnv);
    installShutdown(
      { stop: () => Promise.reject(new Error('close failed')) },
      telemetry,
      logger,
      proc,
    );
    proc.handlers.get('SIGINT')?.('SIGINT');
    await vi.waitFor(() => {
      expect(proc.exitCodes).toEqual([1]);
    });
  });

  it('exits with 1 when shutdown hangs past the timeout', async () => {
    vi.useFakeTimers();
    try {
      const proc = fakeProcess(validEnv);
      installShutdown(
        { stop: () => new Promise<void>(() => undefined) },
        telemetry,
        logger,
        proc,
        50,
      );
      proc.handlers.get('SIGTERM')?.('SIGTERM');
      await vi.advanceTimersByTimeAsync(60);
      expect(proc.exits).toEqual([1]);
    } finally {
      vi.useRealTimers();
    }
  });
});
