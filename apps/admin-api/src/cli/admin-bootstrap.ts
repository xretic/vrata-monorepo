// SPDX-License-Identifier: Apache-2.0
// `vrata admin bootstrap --email <address>` (B1.21, SEC-AUTH-11): the only way to create the
// first administrator. It prints a one-time 24-hour link to stdout for the operator; the token
// is never logged and only its hash is stored.

import type { BootstrapResult } from '@vrata/db';
import { accountLink } from '@vrata/contracts/links';
import { z } from 'zod';

const email = z.string().trim().max(254).pipe(z.email());

/** `--email x` or `--email=x`, nothing else. */
export function parseBootstrapArgs(args: readonly string[]): string | undefined {
  const [first, second, ...rest] = args;
  const raw =
    first === '--email' && rest.length === 0
      ? second
      : first?.startsWith('--email=') === true && second === undefined
        ? first.slice('--email='.length)
        : undefined;
  const parsed = email.safeParse(raw);
  return parsed.success ? parsed.data : undefined;
}

export interface AdminBootstrapDeps {
  bootstrap(email: string): Promise<BootstrapResult>;
  /** `${VRATA_PUBLIC_AUTH_URL}/realms/system` (the admin issuer). */
  readonly systemRealmUrl: string;
  out(line: string): void;
  err(line: string): void;
}

const REFUSALS: Readonly<Record<'owner_exists' | 'email_in_use', string>> = {
  owner_exists:
    'refused: an owner already exists. Further administrators are added by an owner in the console. Lost access? See docs/architecture/deployment.md#locked-out-administrator',
  email_in_use: 'refused: this address belongs to an existing system realm account.',
};

/** Returns the process exit code: 0 link printed, 1 refused. */
export async function runAdminBootstrap(
  address: string,
  deps: AdminBootstrapDeps,
): Promise<number> {
  const result = await deps.bootstrap(address);
  if (!result.ok) {
    deps.err(REFUSALS[result.reason]);
    return 1;
  }
  deps.out(
    result.reissued
      ? `A new link for ${address}; the previous one no longer works.`
      : `Owner account created for ${address}.`,
  );
  deps.out('Open this link within 24 hours to set the password. It works once.');
  deps.out('The first sign-in then asks to set up an authenticator app (TOTP).');
  deps.out(accountLink(deps.systemRealmUrl, 'reset-password', result.token));
  return 0;
}
