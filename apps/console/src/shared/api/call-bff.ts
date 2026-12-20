// SPDX-License-Identifier: Apache-2.0
// The only way browser code reaches the server: our own route handlers under /api (ADR-0009).
import { z } from 'zod';

const ERROR_CODES = [
  'invalid_request',
  'signed_out',
  'forbidden',
  'not_found',
  'conflict',
  'unavailable',
] as const;
export type BffErrorCode = (typeof ERROR_CODES)[number];

const errorBody = z.object({ error: z.enum(ERROR_CODES) });

class BffError extends Error {
  readonly code: BffErrorCode;

  constructor(code: BffErrorCode) {
    super(code);
    this.name = 'BffError';
    this.code = code;
  }
}

export function bffErrorCode(error: unknown): BffErrorCode {
  return error instanceof BffError ? error.code : 'unavailable';
}

export interface BffWrite {
  readonly method: 'POST' | 'PUT';
  readonly body: object;
}

/** The session ended while the page was open: back through sign-in to the same page. */
function signInAgain(): void {
  const { pathname, search } = window.location;
  const query = new URLSearchParams({ returnTo: `${pathname}${search}` });
  window.location.assign(`/auth/login?${query.toString()}`);
}

/** Returns the checked answer or throws a `BffError`, as TanStack Query expects. */
export async function callBff<T>(path: string, answer: z.ZodType<T>, write?: BffWrite): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      cache: 'no-store',
      ...(write === undefined
        ? {}
        : {
            method: write.method,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(write.body),
          }),
    });
  } catch {
    throw new BffError('unavailable');
  }
  const body: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const parsed = errorBody.safeParse(body);
    if (parsed.data?.error === 'signed_out') signInAgain();
    throw new BffError(parsed.success ? parsed.data.error : 'unavailable');
  }
  const parsed = answer.safeParse(body);
  if (!parsed.success) throw new BffError('unavailable');
  return parsed.data;
}

/** Builds `/api/realms/{realm}/…` with every part escaped. */
export function bffPath(realm: string, ...parts: readonly string[]): string {
  return ['/api/realms', ...[realm, ...parts].map((part) => encodeURIComponent(part))].join('/');
}
