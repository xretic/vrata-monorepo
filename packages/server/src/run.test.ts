// SPDX-License-Identifier: Apache-2.0
import { Writable } from 'node:stream';
import { createLogger, type Telemetry } from '@vrata/logger';
import { describe, expect, it, vi } from 'vitest';
import {
  installShutdown,
  nodeProcess,
  onceStop,
  runService,
  type ProcessPort,
  type RuntimeSettings,
  type Stoppable,
} from './run.js';

interface FakeProcess extends ProcessPort<RuntimeSettings> {
  readonly exits: number[];
  readonly exitCodes: number[];
  readonly logs: () => string;
  readonly handlers: Map<NodeJS.Signals, (signal: NodeJS.Signals) => void>;
  readonly crash: (error: unknown) => void;
}

const settings: RuntimeSettings = { logLevel: 'info', otlpEndpoint: undefined };

function fakeProcess(config: RuntimeSettings | null = settings): FakeProcess {
  const exits: number[] = [];
  const exitCodes: number[] = [];
  const chunks: string[] = [];
  const handlers = new Map<NodeJS.Signals, (signal: NodeJS.Signals) => void>();
  let onCrash: ((error: unknown) => void) | undefined;
  return {
    loadConfig: () => config ?? undefined,
    exit: (code) => exits.push(code),
    setExitCode: (code) => exitCodes.push(code),
    onceSignal: (signal, handler) => handlers.set(signal, handler),
    onCrash: (handler) => {
      onCrash = handler;
    },
    crash: (error) => onCrash?.(error),
    logDestination: new Writable({
      write(chunk: Buffer, _encoding, callback) {
        chunks.push(chunk.toString('utf8'));
        callback();
      },
    }),
    exits,
    exitCodes,
    logs: () => chunks.join(''),
    handlers,
  };
}

const telemetry: Telemetry = {
  enabled: false,
  scrapeMetrics: () => Promise.resolve(''),
  shutdown: () => Promise.resolve(),
};
const silent = createLogger({ service: 'run-test', level: 'silent' });

describe('runService', () => {
  it('SEC-DATA-04: exits with 1 when the configuration is invalid', async () => {
    const proc = fakeProcess(null);
    const start = vi.fn();
    expect(await runService({ service: 'svc', proc, start })).toBeUndefined();
    expect(proc.exits).toEqual([1]);
    expect(start).not.toHaveBeenCalled();
  });

  it('SEC-DATA-03: logs a redacted fatal line and exits when start fails', async () => {
    const proc = fakeProcess();
    const jwt = ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiIxIn0', 'c2lnbmF0dXJl'].join('.');
    const running = await runService({
      service: 'svc',
      proc,
      start: () => Promise.reject<Stoppable>(new Error(`bad token ${jwt}`)),
    });
    expect(running).toBeUndefined();
    expect(proc.exits).toEqual([1]);
    expect(proc.logs()).toContain('svc failed to start');
    expect(proc.logs()).not.toContain(jwt);
  });

  it('SEC-DATA-03: an uncaught error is logged without its data, and ends the process', async () => {
    const proc = fakeProcess();
    await runService({
      service: 'svc',
      proc,
      start: () => Promise.resolve({ stop: () => Promise.resolve() }),
    });
    const query = 'select 1 where email = $1';
    proc.crash(
      Object.assign(new Error(`Failed query: ${query}\nparams: ada@example.test`), {
        query,
        params: ['ada@example.test'],
      }),
    );
    expect(proc.exits).toEqual([1]);
    expect(proc.logs()).toContain('svc crashed');
    expect(proc.logs()).toContain(query);
    expect(proc.logs()).not.toContain('ada@example.test');
    // The fake process lives on, and OpenTelemetry registers once per process: release it.
    proc.handlers.get('SIGTERM')?.('SIGTERM');
    await vi.waitFor(() => {
      expect(proc.exitCodes).toEqual([0]);
    });
  });

  it('starts and installs signal handlers', async () => {
    const proc = fakeProcess();
    const stop = vi.fn(() => Promise.resolve());
    const running = await runService({
      service: 'svc',
      proc,
      start: () => Promise.resolve({ stop }),
    });
    expect(running).toBeDefined();
    proc.handlers.get('SIGTERM')?.('SIGTERM');
    await vi.waitFor(() => {
      expect(proc.exitCodes).toEqual([0]);
    });
    expect(stop).toHaveBeenCalledWith('SIGTERM');
  });
});

describe('installShutdown', () => {
  it('sets exit code 1 when stopping fails', async () => {
    const proc = fakeProcess();
    installShutdown(
      { stop: () => Promise.reject(new Error('close failed')) },
      telemetry,
      silent,
      proc,
    );
    proc.handlers.get('SIGINT')?.('SIGINT');
    await vi.waitFor(() => {
      expect(proc.exitCodes).toEqual([1]);
    });
  });

  it('ends a process that something keeps alive after a clean stop', async () => {
    vi.useFakeTimers();
    try {
      const proc = fakeProcess();
      installShutdown({ stop: () => Promise.resolve() }, telemetry, silent, proc, 50);
      proc.handlers.get('SIGTERM')?.('SIGTERM');
      await vi.advanceTimersByTimeAsync(10);
      expect(proc.exitCodes).toEqual([0]);
      expect(proc.exits).toEqual([]);
      await vi.advanceTimersByTimeAsync(60);
      expect(proc.exits).toEqual([1]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('exits with 1 when shutdown hangs past the timeout', async () => {
    vi.useFakeTimers();
    try {
      const proc = fakeProcess();
      installShutdown(
        { stop: () => new Promise<void>(() => undefined) },
        telemetry,
        silent,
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

describe('onceStop', () => {
  it('closes once and logs the first signal only', async () => {
    const chunks: string[] = [];
    const logger = createLogger({
      service: 'run-test',
      level: 'info',
      destination: new Writable({
        write(chunk: Buffer, _encoding, callback) {
          chunks.push(chunk.toString('utf8'));
          callback();
        },
      }),
    });
    const close = vi.fn(() => Promise.resolve());
    const stop = onceStop(logger, 'svc', close);
    await stop('SIGTERM');
    await stop('SIGINT');
    expect(close).toHaveBeenCalledTimes(1);
    expect(chunks.join('').match(/svc shutting down/g)).toHaveLength(1);
  });
});

describe('nodeProcess', () => {
  it('uses the given config loader and records the exit code without exiting', () => {
    const proc = nodeProcess(() => settings);
    expect(proc.loadConfig()).toBe(settings);
    const handler = vi.fn();
    proc.onCrash(handler);
    expect(process.listeners('uncaughtException')).toContain(handler);
    process.off('uncaughtException', handler);
    const previous = process.exitCode;
    try {
      proc.setExitCode(0);
      expect(process.exitCode).toBe(0);
    } finally {
      process.exitCode = previous;
    }
  });
});
