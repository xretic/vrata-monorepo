// SPDX-License-Identifier: Apache-2.0
import { interactionError, weakPassword } from '@vrata/contracts/interaction';
import type { z } from 'zod';
import type { ApiResult } from './result';

const TIMEOUT_MS = 15_000;

/**
 * Posts JSON to our own origin (SEC-SESS-03) and checks the answer against the contract. Never
 * throws: every failure becomes one of the fixed error codes.
 */
export async function postJson<T extends z.ZodType>(
  path: `/${string}`,
  body: object,
  answer: T,
): Promise<ApiResult<z.infer<T>>> {
  let status: boolean;
  let data: unknown;
  try {
    const response = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = response.ok;
    data = await response.json();
  } catch {
    return { ok: false, error: 'unavailable' };
  }
  if (status) {
    const parsed = answer.safeParse(data);
    return parsed.success ? { ok: true, value: parsed.data } : { ok: false, error: 'unavailable' };
  }
  const weak = weakPassword.safeParse(data);
  if (weak.success) return { ok: false, error: 'weak_password', reason: weak.data.reason };
  const failed = interactionError.safeParse(data);
  return { ok: false, error: failed.success ? failed.data.error : 'unavailable' };
}
