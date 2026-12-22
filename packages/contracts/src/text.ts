// SPDX-License-Identifier: Apache-2.0
import type { z } from 'zod';

const NUL = String.fromCharCode(0);

/**
 * Text that reaches a database query: PostgreSQL refuses NUL characters and unpaired surrogates
 * (`"\ud800"` in JSON), so without this check such input would be answered with a 500 instead of
 * a 400.
 */
export function storable(schema: z.ZodString): z.ZodString {
  return schema.refine((value) => !value.includes(NUL) && value.isWellFormed(), {
    error: 'must be valid text without NUL',
  });
}
