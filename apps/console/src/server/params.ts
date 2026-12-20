// SPDX-License-Identifier: Apache-2.0
import 'server-only';

import { notFound } from 'next/navigation';
import type { z } from 'zod';

/** Checks the parts of a page's address. A malformed one is a page that does not exist. */
export async function pathParams<S extends z.ZodType>(
  schema: S,
  params: Promise<unknown>,
): Promise<z.output<S>> {
  const result = schema.safeParse(await params);
  if (!result.success) notFound();
  return result.data;
}
