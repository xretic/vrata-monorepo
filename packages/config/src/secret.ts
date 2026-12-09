// SPDX-License-Identifier: Apache-2.0
import { inspect } from 'node:util';

const REDACTED = '[REDACTED]';

/**
 * A secret configuration value. It never prints its content: not through `String()`, template
 * literals, `JSON.stringify` or `console.log`/`util.inspect` (SEC-DATA-03). Code that needs the
 * value calls `reveal()` at the point of use (for example when opening a database connection).
 */
export class Secret {
  readonly #value: string;

  constructor(value: string) {
    this.#value = value;
  }

  /** The secret value. Use it, never log, return or store it. */
  reveal(): string {
    return this.#value;
  }

  toString(): string {
    return REDACTED;
  }

  toJSON(): string {
    return REDACTED;
  }

  [inspect.custom](): string {
    return `Secret(${REDACTED})`;
  }
}
