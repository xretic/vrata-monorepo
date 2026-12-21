// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { BUSY, createWorkLimiter } from './work-limiter.js';

function gate() {
  let open: () => void = () => undefined;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { opened, open };
}

describe('SEC-AUTH-05: bounded password hashing (A15)', () => {
  it('runs up to the concurrency, queues up to the queue, and turns the rest away', async () => {
    const limiter = createWorkLimiter({ concurrency: 2, queue: 1 });
    const blocker = gate();
    let running = 0;
    let peak = 0;
    const task = async () => {
      running += 1;
      peak = Math.max(peak, running);
      await blocker.opened;
      running -= 1;
      return 'done';
    };
    const accepted = [limiter.run(task), limiter.run(task), limiter.run(task)];
    expect(await limiter.run(task)).toBe(BUSY);
    blocker.open();
    expect(await Promise.all(accepted)).toEqual(['done', 'done', 'done']);
    expect(peak).toBe(2);
    // Slots are released, failures included.
    await expect(limiter.run(() => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
    expect(await limiter.run(() => Promise.resolve(1))).toBe(1);
  });

  it.each([
    [{ concurrency: 0, queue: 1 }],
    [{ concurrency: 1.5, queue: 1 }],
    [{ concurrency: 1, queue: -1 }],
  ])('refuses %j', (options) => {
    expect(() => createWorkLimiter(options)).toThrow(TypeError);
  });
});
