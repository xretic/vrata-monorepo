// SPDX-License-Identifier: Apache-2.0
// SEC-AUTH-05 / threat A15: argon2id costs 64 MiB of memory per call, and the endpoints that run
// it are public. Without a bound, a burst of sign-in or registration requests exhausts the
// process. This limiter runs at most `concurrency` of them, lets `queue` more wait, and turns
// the rest away at once. It is a stopgap per instance, not the per-account and per-IP rate
// limiting of B1.12.

export const BUSY: unique symbol = Symbol('busy');

export interface WorkLimiter {
  /** Runs `task`, or answers BUSY without running it when every slot and queue place is taken. */
  run<T>(task: () => Promise<T>): Promise<T | typeof BUSY>;
}

export interface WorkLimiterOptions {
  readonly concurrency: number;
  readonly queue: number;
}

export function createWorkLimiter(options: WorkLimiterOptions): WorkLimiter {
  if (!Number.isInteger(options.concurrency) || options.concurrency < 1)
    throw new TypeError('createWorkLimiter: concurrency must be a positive integer');
  if (!Number.isInteger(options.queue) || options.queue < 0)
    throw new TypeError('createWorkLimiter: queue must be a non-negative integer');
  let active = 0;
  const waiting: (() => void)[] = [];

  const release = (): void => {
    const next = waiting.shift();
    if (next === undefined) active -= 1;
    else next();
  };

  return {
    async run(task) {
      if (active < options.concurrency) active += 1;
      else if (waiting.length < options.queue)
        await new Promise<void>((resolve) => waiting.push(resolve));
      else return BUSY;
      try {
        return await task();
      } finally {
        release();
      }
    },
  };
}
