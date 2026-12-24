// SPDX-License-Identifier: Apache-2.0
import { parseArgs } from 'node:util';
import { accountLink } from '@vrata/contracts/links';
import { z } from 'zod';
import type { AdminRecovery } from './repositories/admin-recovery.js';

const address = z.string().trim().max(254).pipe(z.email());

function emailOf(args: readonly string[]): string | undefined {
  try {
    const { values } = parseArgs({ args: [...args], options: { email: { type: 'string' } } });
    return address.safeParse(values.email).data;
  } catch {
    return undefined;
  }
}

export interface RecoveryDeps {
  recover(email: string): Promise<AdminRecovery>;
  /** `${VRATA_PUBLIC_AUTH_URL}/realms/system` */
  readonly systemRealmUrl: string;
  out(line: string): void;
  err(line: string): void;
}

/** Exit code: 0 link printed, 1 refused, 2 wrong usage. */
export async function runRecovery(args: readonly string[], deps: RecoveryDeps): Promise<number> {
  const email = emailOf(args);
  if (email === undefined) {
    deps.err('usage: recover-admin --email <address>');
    return 2;
  }
  const result = await deps.recover(email);
  if (!result.ok) {
    deps.err('refused: no active administrator has this address.');
    deps.err('If no owner is left at all: vrata admin bootstrap --email <address>');
    return 1;
  }
  deps.out(`Password, authenticator app and sessions of ${email} are removed.`);
  deps.out('Open this link within 24 hours to set a new password. It works once.');
  deps.out('The next sign-in then asks to set up an authenticator app (TOTP).');
  deps.out(accountLink(deps.systemRealmUrl, 'reset-password', result.token));
  return 0;
}
