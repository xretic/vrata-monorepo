// SPDX-License-Identifier: Apache-2.0
// What the `rewrap` job tells the operator. KEK ids are fingerprints, not secrets.

import type { Keyring } from '@vrata/crypto';
import type { KekUse, RewrapResult } from './repositories/rewrap.js';

export interface RewrapDeps {
  readonly keyring: Pick<Keyring, 'currentKekId' | 'has'>;
  use(): Promise<readonly KekUse[]>;
  rewrap(): Promise<readonly RewrapResult[]>;
  out(line: string): void;
  err(line: string): void;
}

const APPLY = '--apply';

/** Exit code: 0 when every secret uses the newest KEK, 1 when some do not, 2 for wrong usage. */
export async function runRewrap(args: readonly string[], deps: RewrapDeps): Promise<number> {
  if (args.length > 1 || args.some((arg) => arg !== APPLY)) {
    deps.err(`usage: rewrap [${APPLY}]`);
    return 2;
  }
  const apply = args.includes(APPLY);
  if (apply) {
    for (const { secret, rewrapped, unreadable } of await deps.rewrap()) {
      const failed = unreadable === 0 ? '' : `, ${String(unreadable)} not readable`;
      deps.out(`${secret}: ${String(rewrapped)} encrypted again${failed}`);
    }
    deps.out('');
  }

  const { currentKekId, has } = deps.keyring;
  let old = 0;
  let missing = 0;
  deps.out(`Newest KEK: ${currentKekId}`);
  for (const { secret, kekId, rows } of await deps.use()) {
    const state = kekId === currentKekId ? 'newest' : has(kekId) ? 'old' : 'NOT IN THE KEK FILE';
    if (state === 'old') old += rows;
    if (state === 'NOT IN THE KEK FILE') missing += rows;
    deps.out(`  ${secret.padEnd(28)}  ${kekId}  ${String(rows).padStart(8)}  ${state}`);
  }
  deps.out('');
  if (missing > 0) {
    deps.err(`${String(missing)} value(s) need a KEK that is not in the file: put its line back.`);
  }
  if (old > 0) {
    deps.out(
      apply
        ? `${String(old)} value(s) still use an old KEK. Is a service running that has not been restarted with the new file, or are values not readable? Then run this again.`
        : `${String(old)} value(s) use an old KEK. Restart idp and admin-api with the new file first, then run this with ${APPLY}.`,
    );
  }
  if (old + missing > 0) return 1;
  deps.out('Every secret uses the newest KEK: the older lines of the KEK file can go.');
  return 0;
}
