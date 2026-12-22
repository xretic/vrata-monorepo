// SPDX-License-Identifier: Apache-2.0
// SEC-DATA-03: no secrets in logs. Values are replaced by key, at any depth, and by shape
// (bearer tokens, JWTs, password hashes). Adding a new secret field anywhere in the codebase means adding its key
// here (packages/logger/AGENTS.md).

export const REDACTED = '[REDACTED]';

/** Keys whose values are never logged. Matched case-insensitively, ignoring `-` and `_`. */
export const REDACTED_KEYS = [
  'password',
  'newPassword',
  'secret',
  'clientSecret',
  'token',
  'accessToken',
  'refreshToken',
  'idToken',
  'code',
  'codeVerifier',
  'otp',
  'authorization',
  'cookie',
  'set-cookie',
  'x-api-key',
  'kek',
  'privateKey',
  /** The cancel key of a PostgreSQL connection. */
  'secretKey',
  'privateJwk',
  'passwordHash',
  'currentPassword',
  'clientAssertion',
  'idTokenHint',
  'logoutToken',
  'cookieKeys',
] as const;

const normalize = (key: string): string => key.toLowerCase().replace(/[-_]/g, '');
const SENSITIVE = new Set(REDACTED_KEYS.map(normalize));

/** True when a value stored under `key` must not be logged (`client_secret`, `Set-Cookie`, …). */
export function isSensitiveKey(key: string): boolean {
  return SENSITIVE.has(normalize(key));
}

const BEARER = /^\s*bearer\s+\S+/i;
/** Three base64url segments, the first starting like a JSON header: a JWT or JWS. */
const JWT = /^eyJ[\w-]*\.[\w-]+\.[\w-]*$/;

/** A password hash in PHC form (`$argon2id$v=19$...`): enough to guess the password offline. */
const PASSWORD_HASH = /^\$argon2(?:id|i|d)\$\S+$/;

/** True when the string looks like a credential whatever key it is under. */
export function looksLikeCredential(value: string): boolean {
  return BEARER.test(value) || JWT.test(value) || PASSWORD_HASH.test(value);
}

/** The same shapes inside a longer text: log messages, error messages and stacks. */
const BEARER_INLINE = /\bbearer\s+[^\s"',;]+/gi;
const JWT_INLINE = /\beyJ[\w-]*\.[\w-]+\.[\w-]*/g;
const PASSWORD_HASH_INLINE = /\$argon2(?:id|i|d)\$[^\s"';)]+/g;

/**
 * Returns `text` safe to log: a credential-shaped string becomes `[REDACTED]` as a whole;
 * bearer credentials, JWTs and password hashes inside a longer text are replaced in place
 * (`refresh failed for eyJ…` → `refresh failed for [REDACTED]`).
 */
function redactText(text: string): string {
  if (looksLikeCredential(text)) return REDACTED;
  return cutParameters(text)
    .replace(BEARER_INLINE, `Bearer ${REDACTED}`)
    .replace(JWT_INLINE, REDACTED)
    .replace(PASSWORD_HASH_INLINE, REDACTED);
}

const MAX_DEPTH = 10;

/**
 * Database errors quote the data of the failed statement: Drizzle puts the bound parameters into
 * the message, the stack and `params`; PostgreSQL puts values into `detail` and `where`. These
 * are e-mail addresses, password hashes, session and token IDs, so none of them is logged. What
 * remains (statement text with $1 placeholders, SQLSTATE, table and constraint names) is enough
 * to find the bug.
 */
const DATABASE_VALUE_KEYS = new Set(['params', 'parameters', 'detail', 'where', 'internalQuery']);

/** A Drizzle message inside a text: everything after `params:` may be data, so it all goes. */
function cutParameters(text: string): string {
  const query = text.indexOf('Failed query: ');
  const params = query === -1 ? -1 : text.indexOf('\nparams: ', query);
  return params === -1 ? text : `${text.slice(0, params)}\nparams: ${REDACTED}`;
}

/** SQLSTATE class 22 (data exception): the message quotes the value that did not fit. */
function quotesValue(error: Error): boolean {
  return 'code' in error && /^22[0-9A-Z]{3}$/.test(String(error.code));
}

/** The error's own message without data. The stack repeats it, so it gets the same treatment. */
function safeMessage(error: Error): string {
  if (isDatabaseError(error)) {
    if ('query' in error && typeof error.query === 'string') return `Failed query: ${error.query}`;
    if (quotesValue(error)) return error.message.replace(/"[\s\S]*"/, `"${REDACTED}"`);
  }
  return redactText(error.message);
}

function safeStack(error: Error, message: string): string | undefined {
  const { stack } = error;
  if (stack === undefined || !isDatabaseError(error)) return stack;
  // The message can contain lines that look like frames: skip it by length, never by shape.
  const start = error.message === '' ? -1 : stack.indexOf(error.message);
  const frames = start === -1 ? '' : stack.slice(start + error.message.length);
  return `${error.name}: ${message}${frames}`;
}

/** Drizzle's DrizzleQueryError, or a PostgreSQL error with a five-character SQLSTATE. */
function isDatabaseError(error: Error): boolean {
  if ('query' in error && 'params' in error) return true;
  return 'severity' in error && 'code' in error && /^[0-9A-Z]{5}$/.test(String(error.code));
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isPlainObject(value: object): boolean {
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function hasToJson(value: object): value is { toJSON(): unknown } {
  return 'toJSON' in value && typeof value.toJSON === 'function';
}

function redactValue(value: unknown, depth: number, seen: WeakSet<object>): unknown {
  if (typeof value === 'string') return redactText(value);
  if (typeof value !== 'object' || value === null) return value;
  if (seen.has(value)) return '[Circular]';
  if (depth >= MAX_DEPTH) return '[Truncated]';
  // Raw bytes may be key material; never dump them.
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) return '[Binary]';

  seen.add(value);
  try {
    if (Array.isArray(value)) return value.map((item) => redactValue(item, depth + 1, seen));
    if (value instanceof Error) {
      const message = safeMessage(value);
      const stack = safeStack(value, message);
      const database = isDatabaseError(value);
      const own = Object.fromEntries(
        Object.entries(value).filter(([key]) => !database || !DATABASE_VALUE_KEYS.has(key)),
      );
      // `cause` is not enumerable when passed to the Error constructor; it is often the reason.
      const cause = value.cause === undefined ? {} : { cause: value.cause };
      const errors = value instanceof AggregateError ? { errors: value.errors as unknown[] } : {};
      // `code` is redacted (it may be an authorization code); a SQLSTATE is safe and useful.
      const state = database && 'code' in value ? { sqlstate: value.code } : {};
      return redactEntries(
        { ...own, ...cause, ...errors, ...state, type: value.name, message, stack },
        depth,
        seen,
      );
    }
    if (value instanceof Map) {
      const entries = [...(value as Map<unknown, unknown>)].map(
        ([key, item]): [string, unknown] => [String(key), item],
      );
      return redactEntries(Object.fromEntries(entries), depth, seen);
    }
    if (value instanceof Set) return [...value].map((item) => redactValue(item, depth + 1, seen));
    // Date, URL, config Secret (prints "[REDACTED]") and similar know their own JSON form.
    if (!isPlainObject(value) && hasToJson(value)) {
      return redactValue(value.toJSON(), depth + 1, seen);
    }
    return redactEntries(value, depth, seen);
  } finally {
    seen.delete(value);
  }
}

function redactEntries(
  value: object,
  depth: number,
  seen: WeakSet<object>,
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    result[key] = isSensitiveKey(key) ? REDACTED : redactValue(child, depth + 1, seen);
  }
  return result;
}

/**
 * Returns a copy of `record` that is safe to log: sensitive keys at any depth become
 * `[REDACTED]`, credential-shaped strings too, byte buffers become `[Binary]`, cycles and very
 * deep structures are cut. The input is not modified.
 */
export function redactDeep(record: Readonly<Record<string, unknown>>): Record<string, unknown> {
  return redactEntries(record, 0, new WeakSet());
}

/**
 * Makes the arguments of a pino log call safe before pino formats them. pino passes the message
 * and printf-style arguments (`logger.info('issued %s', token)`) straight to the output, and
 * uses `err.message` as the message of `logger.error(err)`; none of that goes through
 * `formatters.log`. The merging object in first position is left to `formatters.log`.
 */
export function redactLogArguments(args: readonly unknown[]): unknown[] {
  const [first, ...rest] = args;
  if (first instanceof Error && typeof rest[0] !== 'string') {
    // Give pino the (redacted) message it would otherwise take from err.message.
    return [first, safeMessage(first), ...rest.map((arg) => redactLogParameter(arg))];
  }
  // The same for `logger.error({ err })` without a message.
  if (isObject(first) && first['err'] instanceof Error && rest.length === 0) {
    return [first, safeMessage(first['err'])];
  }
  if (typeof first === 'object' && first !== null) {
    return [first, ...rest.map((arg) => redactLogParameter(arg))];
  }
  return args.map((arg) => redactLogParameter(arg));
}

function redactLogParameter(value: unknown): unknown {
  return redactValue(value, 0, new WeakSet());
}
