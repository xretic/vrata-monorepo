// SPDX-License-Identifier: Apache-2.0
// SEC-DATA-03: no secrets in logs. Values are replaced by key, at any depth, and by shape
// (bearer tokens, JWTs). Adding a new secret field anywhere in the codebase means adding its key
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

/** True when the string looks like a credential whatever key it is under. */
export function looksLikeCredential(value: string): boolean {
  return BEARER.test(value) || JWT.test(value);
}

/** The same shapes inside a longer text: log messages, error messages and stacks. */
const BEARER_INLINE = /\bbearer\s+[^\s"',;]+/gi;
const JWT_INLINE = /\beyJ[\w-]*\.[\w-]+\.[\w-]*/g;

/**
 * Returns `text` safe to log: a credential-shaped string becomes `[REDACTED]` as a whole;
 * bearer credentials and JWTs inside a longer text are replaced where they appear
 * (`refresh failed for eyJ…` → `refresh failed for [REDACTED]`).
 */
export function redactText(text: string): string {
  if (looksLikeCredential(text)) return REDACTED;
  return text.replace(BEARER_INLINE, `Bearer ${REDACTED}`).replace(JWT_INLINE, REDACTED);
}

const MAX_DEPTH = 10;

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
      const { name, message, stack } = value;
      const own = Object.fromEntries(Object.entries(value));
      return redactEntries({ ...own, type: name, message, stack }, depth, seen);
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
    return [first, redactText(first.message), ...rest.map((arg) => redactLogParameter(arg))];
  }
  if (typeof first === 'object' && first !== null) {
    return [first, ...rest.map((arg) => redactLogParameter(arg))];
  }
  return args.map((arg) => redactLogParameter(arg));
}

function redactLogParameter(value: unknown): unknown {
  return redactValue(value, 0, new WeakSet());
}
