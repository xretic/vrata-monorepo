// SPDX-License-Identifier: Apache-2.0
import type { z } from 'zod';

const MAX_BODY_LENGTH = 64 * 1_024;

export type JsonWrite<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: 'forbidden' | 'invalid_request' };

/**
 * SEC-SESS-03: a write must come from our own pages and be JSON, which another site cannot send
 * without a CORS preflight that we never answer. `origin` comes from the configuration, never
 * from request headers (ADR-0010); without one, every write is refused.
 */
export async function readJsonWrite<S extends z.ZodType>(
  request: Request,
  origin: string | undefined,
  schema: S,
): Promise<JsonWrite<z.output<S>>> {
  const from = request.headers.get('origin');
  if (from === null || from !== origin) return { ok: false, error: 'forbidden' };
  const invalid = { ok: false, error: 'invalid_request' } as const;
  const type = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase();
  if (type !== 'application/json') return invalid;
  const text = await readText(request);
  if (text === undefined) return invalid;
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return invalid;
  }
  const parsed = schema.safeParse(body);
  return parsed.success ? { ok: true, value: parsed.data } : invalid;
}

/** Stops reading at the limit, so a huge body is never held in memory. */
async function readText(request: Request): Promise<string | undefined> {
  if (request.body === null) return '';
  const reader = request.body.pipeThrough(new TextDecoderStream()).getReader();
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text;
    text += value;
    if (text.length > MAX_BODY_LENGTH) {
      await reader.cancel();
      return undefined;
    }
  }
}
