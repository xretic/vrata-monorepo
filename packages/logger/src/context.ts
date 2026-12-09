// SPDX-License-Identifier: Apache-2.0
// Request-scoped fields added to every log line written while handling a request.

import { AsyncLocalStorage } from 'node:async_hooks';

export interface LogContext {
  readonly request_id?: string;
  readonly trace_id?: string;
  readonly realm?: string;
  readonly client_id?: string;
}

const storage = new AsyncLocalStorage<LogContext>();

/** Runs `fn` with `context` merged over the current one; nested calls add or override fields. */
export function runWithLogContext<T>(context: LogContext, fn: () => T): T {
  return storage.run(Object.freeze({ ...storage.getStore(), ...context }), fn);
}

/** The context of the current async execution, or an empty object outside any request. */
export function getLogContext(): LogContext {
  return storage.getStore() ?? {};
}
