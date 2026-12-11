// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSignalHandler } from './shutdown.js';
import { captureLogger } from './test-support/fixtures.js';

describe('createSignalHandler', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function setup(close: () => Promise<void>) {
    const captured = captureLogger();
    const exit = vi.fn<(code: number) => void>();
    const handler = createSignalHandler({ close }, captured.logger, {
      service: 'idp',
      timeoutMs: 8_000,
      exit,
    });
    return { captured, exit, handler };
  }

  it('closes the server on a signal and does not exit while close succeeds in time', async () => {
    const close = vi.fn(() => Promise.resolve());
    const { captured, exit, handler } = setup(close);

    handler('SIGTERM');
    await vi.advanceTimersByTimeAsync(1_000);

    expect(close).toHaveBeenCalledOnce();
    expect(exit).not.toHaveBeenCalled();
    expect(captured.records()[0]).toMatchObject({ signal: 'SIGTERM', msg: 'idp shutting down' });
  });

  it('exits 1 when close fails', async () => {
    const { exit, handler } = setup(() => Promise.reject(new Error('close failed')));

    handler('SIGINT');
    await vi.advanceTimersByTimeAsync(0);

    expect(exit).toHaveBeenCalledWith(1);
  });

  it('exits 1 when shutdown takes longer than the timeout', async () => {
    const { captured, exit, handler } = setup(() => new Promise<void>(() => undefined));

    handler('SIGTERM');
    await vi.advanceTimersByTimeAsync(7_999);
    expect(exit).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(exit).toHaveBeenCalledWith(1);
    expect(captured.records().at(-1)).toMatchObject({ msg: 'idp shutdown timed out' });
  });
});
